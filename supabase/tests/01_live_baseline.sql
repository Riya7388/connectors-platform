-- Best reconstruction of tables that exist in production but were never
-- committed, from what the frontend and Edge Functions read and write.
-- Policies are deliberately loose: the hardening must hold on top of them.
CREATE TABLE public.mentors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users(id), full_name text,
  profile_photo_url text, date_of_birth date, gender text, phone_number text, personal_email text, city text,
  whatsapp_number text, current_organization text, years_of_experience text, college_name text, branch text,
  degree_type text, year_of_admission int, graduation_year int, current_semester text, top_achievement text,
  journey_tags text[], help_statement text, milestones text, govt_id_url text, student_id_front_url text,
  student_id_back_url text, linkedin_url text, session_durations jsonb, payout_type text, bank_account_number text,
  bank_ifsc text, bank_account_holder text, upi_id text, achievement_proof_urls text[], profile_updated_at timestamptz,
  last_edited_fields text[], application_status text DEFAULT 'pending', verified boolean DEFAULT false, is_paid boolean DEFAULT false);
ALTER TABLE public.mentors ENABLE ROW LEVEL SECURITY;
CREATE POLICY live_open ON public.mentors FOR ALL USING (true) WITH CHECK (true);
CREATE TABLE public.admins (user_id uuid PRIMARY KEY REFERENCES auth.users(id));
CREATE TABLE public.student_profiles (user_id uuid PRIMARY KEY, phone text, updated_at timestamptz);
CREATE TABLE public.mentor_payout_settings (mentor_id uuid PRIMARY KEY, commission_percent numeric, upi_id text);
CREATE TABLE public.speakers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), full_name text, headline text, photo_url text, speaker_type text, mentor_id uuid, is_published boolean);
CREATE TABLE public.workshop_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, description text, speaker_id uuid,
  session_date date, start_time time, duration_minutes int, access_type text, price_amount int, meet_link text,
  capacity int, status text, recording_url text, resource_summary text);
CREATE TABLE public.session_registrations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES public.workshop_sessions(id), user_id uuid, full_name text, email text, phone text,
  year_or_class text, question_for_speaker text, is_nit_verified boolean, payment_status text, razorpay_payment_id text,
  amount_paid int, reminder_sent boolean DEFAULT false, start_mail_sent boolean DEFAULT false,
  registered_at timestamptz DEFAULT now(), UNIQUE (session_id, user_id));
CREATE TABLE public.polls (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), question text, subtitle text, status text, nit_only boolean, closes_at timestamptz);
CREATE TABLE public.poll_options (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), poll_id uuid, label text, sort_order int);
CREATE TABLE public.poll_votes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), poll_id uuid, option_id uuid, user_id uuid);
CREATE TABLE public.topic_suggestions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, email text, title text, status text);
CREATE TABLE public.chat_usage (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, message_count int);
CREATE FUNCTION public.get_admin_booking_requests() RETURNS json LANGUAGE sql SECURITY DEFINER AS $$ SELECT '[]'::json $$;
