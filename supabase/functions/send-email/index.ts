import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { adminClient, corsHeaders, getUser, json } from "../_shared/http.ts"

// Who may cause which email
//   * The database, which proves itself with x-internal-secret.
//   * A signed-in participant of the booking the email is about.
//   * The workshop mailers in the live database, which hold only the public anon
//     key. They are trusted with nothing but "this registrant, this workshop".
// Recipients and content always come from the database, never from the request.
// The previous version sent any HTML to any address for anyone with the anon key.

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
const FROM_EMAIL = 'Connectors <noreply@connectorsapp.info>'
const SITE_URL = 'https://www.connectorsapp.info'

class Refused extends Error {
  constructor(message: string, public status = 403) { super(message) }
}

const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Header-safe: no line breaks, sensible length. */
const subjectText = (value: string) => value.replace(/[\r\n]+/g, ' ').slice(0, 200)

const httpsUrl = (value: unknown) => /^https:\/\/[^\s<>"]+$/i.test(String(value ?? '').trim()) ? String(value).trim() : undefined

const getWorkshopEmailHtml = ({
  badge,
  badgeBg,
  badgeColor,
  title,
  subtitle,
  speakerName,
  sessionTitle,
  sessionDateTime,
  durationMinutes,
  meetLink,
  buttonText,
  footerNote,
}: {
  badge: string
  badgeBg: string
  badgeColor: string
  title: string
  subtitle: string
  speakerName: string
  sessionTitle: string
  sessionDateTime: string
  durationMinutes?: number
  meetLink?: string
  buttonText?: string
  footerNote?: string
}) => {
  ;[title, subtitle, speakerName, sessionTitle, sessionDateTime, footerNote] =
    [title, subtitle, speakerName, sessionTitle, sessionDateTime, footerNote].map((v) => v && esc(v)) as string[]
  meetLink = httpsUrl(meetLink) && esc(meetLink)
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #09090B; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #FFFFFF;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #09090B; padding: 32px 16px;">
    <tr>
      <td align="center">
        <!-- Main Card Container -->
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 560px; background-color: #141417; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 16px; overflow: hidden; text-align: left;">
          
          <!-- Header Banner -->
          <tr>
            <td style="padding: 32px 32px 20px 32px; border-bottom: 1px solid rgba(255, 255, 255, 0.06);">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td>
                    <span style="display: inline-block; padding: 4px 10px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; background-color: ${badgeBg}; color: ${badgeColor}; border-radius: 6px; margin-bottom: 12px;">
                      ${badge}
                    </span>
                    <h1 style="margin: 0; font-size: 22px; font-weight: 800; color: #FFFFFF; line-height: 1.3;">
                      ${title}
                    </h1>
                    <p style="margin: 6px 0 0 0; font-size: 14px; color: #A1A1AA; line-height: 1.5;">
                      ${subtitle}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Session Details Card -->
          <tr>
            <td style="padding: 24px 32px;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #1C1C21; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 12px; padding: 20px;">
                <tr>
                  <td>
                    <h2 style="margin: 0 0 12px 0; font-size: 17px; font-weight: 700; color: #FFFFFF; line-height: 1.4;">
                      ${sessionTitle}
                    </h2>
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="font-size: 13px; color: #A1A1AA; line-height: 1.8;">
                      <tr>
                        <td width="90" style="color: #71717A; font-weight: 600;">Speaker</td>
                        <td style="color: #FFFFFF; font-weight: 600;">${speakerName}</td>
                      </tr>
                      <tr>
                        <td width="90" style="color: #71717A; font-weight: 600;">Schedule</td>
                        <td style="color: #FF9D2E; font-weight: 600;">${sessionDateTime}</td>
                      </tr>
                      ${durationMinutes ? `
                      <tr>
                        <td width="90" style="color: #71717A; font-weight: 600;">Duration</td>
                        <td style="color: #FFFFFF;">${durationMinutes} minutes</td>
                      </tr>
                      ` : ''}
                    </table>
                  </td>
                </tr>
              </table>

              <!-- CTA Button or Message -->
              ${meetLink ? `
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 24px;">
                <tr>
                  <td align="center">
                    <a href="${meetLink}" target="_blank" style="display: block; background: linear-gradient(135deg, #FF9D2E 0%, #FF2D8F 38%, #A855F7 70%, #4F46E5 100%); color: #FFFFFF; font-size: 15px; font-weight: 700; text-decoration: none; padding: 14px 28px; border-radius: 12px; text-align: center; box-shadow: 0 4px 14px rgba(168, 85, 247, 0.25);">
                      ${buttonText || 'Join Live Session'} &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              ` : footerNote ? `
              <div style="margin-top: 20px; padding: 12px 16px; background-color: rgba(255, 157, 46, 0.1); border: 1px solid rgba(255, 157, 46, 0.25); border-radius: 10px; color: #FF9D2E; font-size: 13px; line-height: 1.5;">
                ${footerNote}
              </div>
              ` : ''}

              ${meetLink && footerNote ? `
              <p style="margin: 16px 0 0 0; font-size: 12px; color: #71717A; text-align: center; line-height: 1.5;">
                ${footerNote}
              </p>
              ` : ''}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 20px 32px 28px 32px; border-top: 1px solid rgba(255, 255, 255, 0.06); text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #71717A;">
                Connectors Mentorship Platform &bull; NIT Raipur
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`
}

const page = (paragraphs: string[], button?: { label: string; url: string }) => `
  <div style="font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:15px;line-height:1.6;color:#18181b;max-width:560px">
    ${paragraphs.map((p) => `<p>${p}</p>`).join('')}
    ${button ? `<p><a href="${esc(button.url)}" style="display:inline-block;background:#4F46E5;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:700">${esc(button.label)}</a></p>` : ''}
    <p style="color:#71717a;font-size:13px">Connectors &bull; connectorsapp.info</p>
  </div>`

/** Names are chosen by users. Broken up, so that "Verify at evil.com" is not a link in our email. */
const plainName = (value: unknown) =>
  String(value ?? '').replace(/[\r\n<>]+/g, ' ').replace(/[:/\\@]+/g, ' ').replace(/\.(?=\S)/g, '. ').trim().slice(0, 60)

interface Mail { to: string; subject: string; html: string }

// ---------------------------------------------------------------------------
// Resend
// ---------------------------------------------------------------------------
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function deliver(mail: Mail) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${RESEND_API_KEY}` },
      body: JSON.stringify({ from: FROM_EMAIL, to: [mail.to], subject: subjectText(mail.subject), html: mail.html }),
    })
    if (res.ok) return
    const data = await res.json().catch(() => ({}))
    // Resend allows 2 requests a second.
    if (res.status === 429 && attempt < 3) {
      const retryAfter = Number(res.headers.get('retry-after') ?? NaN)
      await wait((Number.isFinite(retryAfter) ? Math.min(retryAfter, 10) * 1000 : 1500) + Math.random() * 500)
      continue
    }
    throw new Error(`Resend refused the email: status=${res.status} name=${data?.name ?? 'unknown'}`)
  }
}

type Admin = ReturnType<typeof adminClient>

/** Sends once per key and recipient. A failed attempt may be repeated. */
async function sendOnce(admin: Admin, key: string, mails: Mail[]) {
  let sent = 0
  let failure: unknown
  for (const mail of mails) {
    const logKey = `${key}:${mail.to.toLowerCase()}`
    const { error } = await admin.from('email_log').insert({ key: logKey })
    if (error?.code === '23505') continue
    if (error) throw error
    try {
      if (sent > 0) await wait(600)
      await deliver(mail)
      sent++
    } catch (err) {
      await admin.from('email_log').delete().eq('key', logKey)
      failure = err
    }
  }
  if (failure) throw failure
  return sent
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------
const FROM_STUDENT = ['new_request']
const FROM_MENTOR = ['request_accepted', 'request_declined', 'session_confirmed', 'session_rescheduled']
const FROM_EITHER = ['first_message', 'issue_report']
const FROM_DATABASE = ['payment_success', 'payment_expired', 'session_reminder', 'session_reminder_day', 'session_feedback']

const istTime = (date: string, time: string) => new Date(`${date}T${time.slice(0, 5)}:00+05:30`)

function formatSlot(date: string, time: string) {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  }).format(istTime(date, time)) + ' IST'
}

async function bookingMails(admin: Admin, type: string, bookingId: string, callerId: string | null) {
  const { data: b } = await admin.from('booking_requests').select('*').eq('id', bookingId).maybeSingle()
  if (!b) throw new Refused('Booking not found', 404)
  const { data: m } = await admin.from('mentors').select('user_id, full_name').eq('id', b.mentor_id).maybeSingle()
  if (!m) throw new Refused('Booking not found', 404)

  if (callerId) {
    const permitted =
      (FROM_STUDENT.includes(type) && callerId === b.student_id) ||
      (FROM_MENTOR.includes(type) && callerId === m.user_id) ||
      (FROM_EITHER.includes(type) && (callerId === b.student_id || callerId === m.user_id))
    if (!permitted) throw new Refused('Not allowed')
  }

  const account = async (id: string) => {
    const { data, error } = await admin.auth.admin.getUserById(id)
    if (error || !data.user?.email) throw new Error(`No account for user ${id}`)
    return { email: data.user.email, name: plainName(data.user.user_metadata?.full_name || data.user.email.split('@')[0]) }
  }
  const student = await account(b.student_id)
  const mentor = { email: (await account(m.user_id)).email, name: plainName(m.full_name) || 'Your mentor' }
  const S = esc(student.name), M = esc(mentor.name)
  const slot = b.confirmed_date && b.confirmed_time ? formatSlot(b.confirmed_date, b.confirmed_time) : ''
  const chat = `${SITE_URL}/#chat/${b.id}`
  const open = { label: 'Open the conversation', url: chat }
  const link = httpsUrl(b.meet_link)

  // The email has to be true, whoever asks for it.
  const requireStatus = (...allowed: string[]) => {
    if (!allowed.includes(b.status)) throw new Refused('Not applicable to this booking', 409)
  }
  let key = `${type}:${b.id}`

  switch (type) {
    case 'new_request':
      requireStatus('pending')
      return { key, mails: [{ to: mentor.email, subject: `New mentorship request from ${student.name}`,
        html: page([`Hi ${M},`, `<strong>${S}</strong> has asked for a mentorship session with you.`, 'Please accept or decline within 48 hours.'],
          { label: 'View the request', url: `${SITE_URL}/#dashboard` }) }] }
    case 'request_accepted':
      requireStatus('accepted', 'time_confirmed')
      return { key, mails: [{ to: student.email, subject: `${mentor.name} accepted your request`,
        html: page([`Hi ${S},`, `<strong>${M}</strong> accepted your request. Agree on a time in the chat within 7 days.`], open) }] }
    case 'request_declined':
      requireStatus('declined')
      return { key, mails: [{ to: student.email, subject: 'Update on your mentorship request',
        html: page([`Hi ${S},`, `<strong>${M}</strong> is unable to connect right now. There are other mentors who can help.`],
          { label: 'Browse mentors', url: `${SITE_URL}/#find-mentor` }) }] }
    case 'first_message': {
      const { count } = await admin.from('chat_messages').select('id', { count: 'exact', head: true })
        .eq('booking_request_id', b.id).eq('sender_id', callerId).eq('is_system', false)
      if (!count) throw new Refused('Not applicable to this booking', 409)
      const fromStudent = callerId === b.student_id
      const [from, to] = fromStudent ? [student, mentor] : [mentor, student]
      return { key, mails: [{ to: to.email, subject: `New message from ${from.name} on Connectors`,
        html: page([`Hi ${esc(to.name)},`, `<strong>${esc(from.name)}</strong> sent you a message.`], open) }] }
    }
    case 'session_confirmed':
    case 'session_rescheduled': {
      requireStatus('time_confirmed')
      key += `:${b.confirmed_date}T${b.confirmed_time}`
      const moved = type === 'session_rescheduled'
      const subject = `${moved ? 'Session moved to' : 'Session confirmed for'} ${slot}`
      const owes = b.payment_status === 'pending'
      const due = b.payment_due_at
        ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(b.payment_due_at)) + ' IST'
        : ''
      const when = (other: string) => `Your session with <strong>${other}</strong> is ${moved ? 'now' : 'set for'} <strong>${esc(slot)}</strong> (${esc(b.confirmed_duration_minutes)} minutes).`
      return { key, mails: [
        { to: student.email, subject, html: page([`Hi ${S},`, when(M),
          ...(owes ? [`<strong>Pay ₹${esc(b.amount_due)} by ${esc(due)}</strong> to keep this slot. It is released if it is not paid for.`] : [])],
          owes ? { label: 'Pay and secure the slot', url: chat } : open) },
        { to: mentor.email, subject, html: page([`Hi ${M},`, when(S),
          owes ? 'We will let you add the meeting link once the student has paid.' : 'Please add the meeting link in the chat.'], open) },
      ] }
    }
    case 'issue_report': {
      const { data: report } = await admin.from('session_reports').select('id, reason, details')
        .eq('booking_request_id', b.id).eq('reported_by', callerId).order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (!report) throw new Refused('Not applicable to this booking', 409)
      const { data: admins } = await admin.from('admins').select('user_id')
      const inboxes = await Promise.all((admins ?? []).map((a) => account(a.user_id)))
      const reporter = callerId === b.student_id ? `${student.name} (student)` : `${mentor.name} (mentor)`
      return { key: `${type}:${report.id}`, mails: inboxes.map((inbox) => ({ to: inbox.email,
        subject: `[Issue report] ${plainName(report.reason)} from ${reporter}`,
        html: page([`<strong>From:</strong> ${esc(reporter)}`, `<strong>Student:</strong> ${S}<br><strong>Mentor:</strong> ${M}`,
          `<strong>Reason:</strong> ${esc(report.reason)}`, `<strong>Details:</strong> ${esc(report.details || 'None given')}`, `<strong>Booking:</strong> ${esc(b.id)}`],
          { label: 'Open the admin console', url: `${SITE_URL}/#admin` }) })) }
    }
    case 'payment_success':
      return { key, mails: [
        { to: student.email, subject: `Payment received: session with ${mentor.name}`,
          html: page([`Hi ${S},`, `We received your payment of ₹${esc(b.amount_due)}. Your session with <strong>${M}</strong> on <strong>${esc(slot)}</strong> is booked.`], open) },
        { to: mentor.email, subject: `${student.name} has paid: please add your meeting link`,
          html: page([`Hi ${M},`, `Your session with <strong>${S}</strong> on <strong>${esc(slot)}</strong> is booked. Please add the meeting link now.`], { label: 'Add the link', url: chat }) },
      ] }
    case 'payment_expired':
      return { key, mails: [
        { to: student.email, subject: 'Your session slot was released',
          html: page([`Hi ${S},`, `We did not receive payment for your session with <strong>${M}</strong> on ${esc(slot)}, so the slot has been released. You can send a new request at any time.`],
            { label: 'Request again', url: `${SITE_URL}/#mentor-profile/${b.mentor_id}` }) },
        { to: mentor.email, subject: 'A session slot was released',
          html: page([`Hi ${M},`, `The student did not pay in time for the session on ${esc(slot)}, so you are free then.`]) },
      ] }
    case 'session_reminder':
    case 'session_reminder_day': {
      requireStatus('time_confirmed')
      key += `:${b.confirmed_date}T${b.confirmed_time}`
      const minutes = Math.max(1, Math.round((istTime(b.confirmed_date, b.confirmed_time).getTime() - Date.now()) / 60000))
      const soon = type === 'session_reminder'
      const subject = soon ? `Reminder: your session starts in ${minutes} minutes` : `Reminder: session on ${slot}`
      const line = (other: string) => `Your session with <strong>${other}</strong> starts ${soon ? `in about ${minutes} minutes` : 'soon'}: <strong>${esc(slot)}</strong>.`
      const join = link ? { label: 'Join the session', url: link } : open
      return { key, mails: [
        { to: student.email, subject, html: page([`Hi ${S},`, line(M), ...(link ? [] : ['Your mentor will add the meeting link in the chat.'])], join) },
        { to: mentor.email, subject, html: page([`Hi ${M},`, line(S), ...(link ? [] : ['<strong>You have not added a meeting link yet.</strong> The student cannot join without it.'])],
          link ? join : { label: 'Add the link', url: chat }) },
      ] }
    }
    case 'session_feedback':
      requireStatus('time_confirmed')
      key += `:${b.confirmed_date}T${b.confirmed_time}`
      return { key, mails: [
        { to: student.email, subject: `How was your session with ${mentor.name}?`,
          html: page([`Hi ${S},`, `Did your session with <strong>${M}</strong> take place? Tell us and leave a rating. It takes a few seconds and helps other students.`], { label: 'Rate the session', url: chat }) },
        { to: mentor.email, subject: `Did your session with ${student.name} take place?`,
          html: page([`Hi ${M},`, `Please confirm whether your session with <strong>${S}</strong> on ${esc(slot)} took place.`], { label: 'Confirm', url: chat }) },
      ] }
  }
  throw new Refused('Unknown email type', 400)
}

// ---------------------------------------------------------------------------
// Mentor applications
// ---------------------------------------------------------------------------
async function mentorMails(admin: Admin, type: string, mentorId: string) {
  const { data: m } = await admin.from('mentors').select('user_id, full_name, review_note, reviewed_at').eq('id', mentorId).maybeSingle()
  if (!m) throw new Refused('Mentor not found', 404)
  const { data } = await admin.auth.admin.getUserById(m.user_id)
  if (!data.user?.email) throw new Error('Mentor has no account email')
  const key = `${type}:${mentorId}:${m.reviewed_at ?? ''}`
  const name = esc(plainName(m.full_name))
  if (type === 'mentor_approved') {
    return { key, mails: [{ to: data.user.email, subject: 'Welcome to Connectors: your mentor profile is live',
      html: page([`Congratulations ${name}!`, 'Your mentor application has been approved and students can now book sessions with you.'],
        { label: 'Go to your dashboard', url: `${SITE_URL}/#dashboard` }) }] }
  }
  return { key, mails: [{ to: data.user.email, subject: 'Your Connectors mentor application needs changes',
    html: page([`Hi ${name},`, 'We could not approve your mentor application yet.', `<strong>Reason:</strong> ${esc(m.review_note)}`, 'You can update your details and submit it again.'],
      { label: 'Update your application', url: `${SITE_URL}/#become-mentor` }) }] }
}

// ---------------------------------------------------------------------------
// Workshops
// ---------------------------------------------------------------------------
async function sendWorkshopMails(admin: Admin, type: string, body: any) {
  const emails = [body.to].flat().filter((e): e is string => typeof e === 'string').slice(0, 100)
  const title = typeof body.data?.session_title === 'string' ? body.data.session_title : ''
  if (!emails.length || !title) throw new Refused('Not a workshop registration', 400)

  const { data: rows, error } = await admin.from('session_registrations')
    .select('id, full_name, email, payment_status, session:workshop_sessions!inner(title, session_date, start_time, duration_minutes, meet_link, status, speaker:speakers(full_name))')
    .in('email', emails).eq('session.title', title).in('payment_status', ['paid', 'not_required'])
  if (error) throw error

  let sent = 0
  for (const row of rows ?? []) {
    const s = row.session as any
    const start = istTime(s.session_date, s.start_time).getTime()
    const end = start + s.duration_minutes * 60000
    const now = Date.now()
    // Without this, anyone who knows an address could trigger "Live now" early.
    if (s.status === 'cancelled' || now > end) continue
    if (type === 'workshop_reminder' && now < start - 26 * 3600000) continue
    if (type === 'workshop_started' && now < start - 20 * 60000 && s.status !== 'live') continue

    const name = plainName(row.full_name) || 'there'
    const common = {
      sessionTitle: s.title, speakerName: s.speaker?.full_name || 'Connectors Team',
      sessionDateTime: formatSlot(s.session_date, s.start_time), durationMinutes: s.duration_minutes,
    }
    const meetLink = httpsUrl(s.meet_link)
    const mail = type === 'workshop_registered' ? {
      subject: `Registration Confirmed: ${s.title}`,
      html: getWorkshopEmailHtml({ ...common, badge: 'Registration Confirmed', badgeBg: 'rgba(16, 185, 129, 0.15)', badgeColor: '#10B981',
        title: `You're registered, ${name}!`, subtitle: 'Your seat has been reserved.',
        footerNote: "We'll email you the direct Google Meet link before the session starts. Zero spam." }),
    } : type === 'workshop_reminder' ? {
      subject: `⏰ Starting Soon: ${s.title}`,
      html: getWorkshopEmailHtml({ ...common, badge: 'Starting Soon', badgeBg: 'rgba(255, 157, 46, 0.15)', badgeColor: '#FF9D2E',
        title: 'Workshop Starting Soon!', subtitle: `Hi ${name}, get ready! The masterclass is about to begin.`, meetLink, buttonText: 'Join Live Workshop',
        footerNote: meetLink ? 'Please join on time to get the most out of the interactive Q&A.' : 'The live session link will follow shortly.' }),
    } : {
      subject: `🔴 LIVE NOW: ${s.title}`,
      html: getWorkshopEmailHtml({ ...common, badge: '🔴 Live Now', badgeBg: 'rgba(239, 68, 68, 0.15)', badgeColor: '#EF4444',
        title: "We're Live Now!", subtitle: `Hi ${name}, the workshop has started. Join the room below:`, meetLink, buttonText: 'Enter Live Room',
        footerNote: meetLink ? 'Please note: This link is personal to your registration.' : 'The live session link will follow shortly.' }),
    }
    // The bulk mailers space their calls out with delay_ms.
    // Not if it went out before, or anyone could keep this function busy for free.
    const key = `${type}:${row.id}:${s.session_date}T${s.start_time}`
    const { data: before } = await admin.from('email_log').select('key').eq('key', `${key}:${String(row.email).toLowerCase()}`).maybeSingle()
    if (before) continue
    if (sent === 0 && Number.isFinite(body.delay_ms)) await wait(Math.min(Math.max(body.delay_ms, 0), 100000))
    sent += await sendOnce(admin, key, [{ to: row.email, ...mail }])
  }
  return sent
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })

  try {
    const admin = adminClient()
    const body = (await req.json().catch(() => null)) ?? {}
    const type = String(body.type ?? '')

    if (!RESEND_API_KEY) {
      console.log('RESEND_API_KEY not set. Skipping email.')
      return json(req, 200, { sent: 0 })
    }
    if (['workshop_registered', 'workshop_reminder', 'workshop_started'].includes(type)) {
      return json(req, 200, { sent: await sendWorkshopMails(admin, type, body) })
    }

    const secret = req.headers.get('x-internal-secret')
    const internal = secret !== null && (await admin.rpc('verify_internal_secret', { p_secret: secret })).data === true

    let batch
    if (internal && ['mentor_approved', 'mentor_rejected'].includes(type)) {
      batch = await mentorMails(admin, type, String(body.mentorId))
    } else if (internal && FROM_DATABASE.includes(type)) {
      batch = await bookingMails(admin, type, String(body.bookingId), null)
    } else {
      const user = await getUser(req, admin)
      if (!user) throw new Refused('Unauthorized', 401)
      if (typeof body.bookingId !== 'string') throw new Refused('Missing bookingId', 400)
      batch = await bookingMails(admin, type, body.bookingId, user.id)
    }
    return json(req, 200, { sent: await sendOnce(admin, batch.key, batch.mails) })
  } catch (err) {
    if (err instanceof Refused) return json(req, err.status, { error: err.message })
    console.error('send-email failed:', err)
    return json(req, 500, { error: 'The email could not be sent.' })
  }
})
