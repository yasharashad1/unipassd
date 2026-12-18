-- Keep email verification and institutional approval as separate stages.
-- These RPCs may only submit a new, authenticated, email-confirmed application.
CREATE OR REPLACE FUNCTION public.submit_student_verification(
  p_full_name text, p_student_id text, p_university_id uuid,
  p_avatar_path text, p_student_document_path text, p_identity_document_type text,
  p_gender text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_doc text := COALESCE(p_identity_document_type, 'student_id_card');
BEGIN
  IF v_uid IS NULL THEN RETURN json_build_object('error','not_authenticated'); END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_uid AND email_confirmed_at IS NOT NULL) THEN
    RETURN json_build_object('error','email_not_verified');
  END IF;
  PERFORM 1 FROM public.profiles WHERE id = v_uid AND role = 'student' AND status = 'pending'
    AND student_document_path IS NULL AND student_card_url IS NULL AND identity_document_path IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('error','application_already_exists'); END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.universities u JOIN auth.users au ON au.id = v_uid
    WHERE u.id = p_university_id AND u.is_active
      AND lower(split_part(au.email, '@', 2)) = ANY(u.email_domains)
  ) THEN RETURN json_build_object('error','invalid_university_email'); END IF;
  IF NULLIF(btrim(p_full_name), '') IS NULL OR NULLIF(btrim(p_student_id), '') IS NULL THEN
    RETURN json_build_object('error','required_fields');
  END IF;
  IF p_avatar_path IS NULL OR p_avatar_path NOT LIKE v_uid::text || '/avatar.%' THEN
    RETURN json_build_object('error','invalid_avatar_path');
  END IF;
  IF p_student_document_path IS NULL OR p_student_document_path NOT LIKE v_uid::text || '/student-card.%' THEN
    RETURN json_build_object('error','invalid_document_path');
  END IF;
  IF v_doc NOT IN ('student_id_card','cnic') THEN RETURN json_build_object('error','invalid_document_type'); END IF;
  IF p_gender IS NOT NULL AND p_gender NOT IN ('male','female') THEN RETURN json_build_object('error','invalid_gender'); END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'student-docs' AND name = p_avatar_path)
     OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'student-docs' AND name = p_student_document_path) THEN
    RETURN json_build_object('error','upload_missing');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE role = 'student' AND student_id = btrim(p_student_id)
      AND university_id = p_university_id AND id <> v_uid
  ) THEN
    RETURN json_build_object('error','student_id_taken');
  END IF;

  UPDATE public.profiles SET
    full_name = btrim(p_full_name),
    student_id = btrim(p_student_id),
    university_id = p_university_id,
    gender = COALESCE(p_gender, gender),
    avatar_path = p_avatar_path,
    student_document_path = p_student_document_path,
    identity_document_type = v_doc,
    pending_avatar_path = NULL,
    pending_student_document_path = NULL,
    pending_identity_document_type = NULL,
    status = 'pending'
  WHERE id = v_uid;

  INSERT INTO public.admin_approvals (profile_id, decision)
  VALUES (v_uid, 'pending')
  ON CONFLICT (profile_id) DO UPDATE SET decision = 'pending', decided_at = NULL, notes = NULL;

  RETURN json_build_object('success', true);
END $$;

CREATE OR REPLACE FUNCTION public.register_organizer(
  p_society_name text, p_contact_person text, p_university_id uuid,
  p_organizer_type text, p_identity_document_path text
)
RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RETURN json_build_object('error','not_authenticated'); END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_uid AND email_confirmed_at IS NOT NULL) THEN
    RETURN json_build_object('error','email_not_verified');
  END IF;
  PERFORM 1 FROM public.profiles WHERE id = v_uid AND role = 'student' AND status = 'pending'
    AND student_document_path IS NULL AND student_card_url IS NULL AND identity_document_path IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('error','application_already_exists'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.universities WHERE id = p_university_id AND is_active) THEN
    RETURN json_build_object('error','invalid_university');
  END IF;
  IF p_organizer_type = 'university_society' AND NOT EXISTS (
    SELECT 1 FROM public.universities u JOIN auth.users au ON au.id = v_uid
    WHERE u.id = p_university_id AND lower(split_part(au.email, '@', 2)) = ANY(u.email_domains)
  ) THEN RETURN json_build_object('error','invalid_university_email'); END IF;
  IF p_society_name IS NULL OR btrim(p_society_name) = '' THEN RETURN json_build_object('error','missing_society'); END IF;
  IF p_contact_person IS NULL OR btrim(p_contact_person) = '' THEN RETURN json_build_object('error','missing_contact'); END IF;
  IF p_university_id IS NULL THEN RETURN json_build_object('error','missing_university'); END IF;
  IF p_organizer_type IS NULL OR p_organizer_type NOT IN ('university_society','external_company') THEN
    RETURN json_build_object('error','invalid_organizer_type');
  END IF;
  IF p_identity_document_path IS NULL
     OR p_identity_document_path NOT LIKE v_uid::text || '/organizer-id.%' THEN
    RETURN json_build_object('error','invalid_identity_path');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'student-docs' AND name = p_identity_document_path) THEN
    RETURN json_build_object('error','upload_missing');
  END IF;

  UPDATE public.profiles
  SET role = 'organizer',
      status = 'pending',
      society_name = btrim(p_society_name),
      contact_person = btrim(p_contact_person),
      full_name = btrim(p_contact_person),
      university_id = p_university_id,
      organizer_type = p_organizer_type,
      identity_document_path = p_identity_document_path
  WHERE id = v_uid;

  RETURN json_build_object('success', true);
END $$;
