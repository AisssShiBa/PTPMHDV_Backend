import net from 'node:net'
import tls from 'node:tls'

interface SmtpConfig {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  from: string
}

function getSmtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim()
  const user = process.env.SMTP_USER?.trim()
  const rawPass = process.env.SMTP_PASS?.trim()
  if (!host || !user || !rawPass) return null
  const pass = host.toLowerCase() === 'smtp.gmail.com' ? rawPass.replace(/\s+/g, '') : rawPass

  const port = parseInt(process.env.SMTP_PORT || '465', 10)
  const secure = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE.toLowerCase() === 'true'
    : port === 465
  const from = process.env.SMTP_FROM?.trim() || `FinVault <${user}>`

  return { host, port, secure, user, pass, from }
}

function readSmtpResponse(socket: net.Socket | tls.TLSSocket): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = ''
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8')
      if (!buffer.endsWith('\r\n')) return
      const lines = buffer.split('\r\n').filter(Boolean)
      const last = lines[lines.length - 1]
      if (last && /^\d{3}\s/.test(last)) {
        cleanup()
        resolve(buffer)
      }
    }
    const onError = (err: Error) => {
      cleanup()
      reject(err)
    }
    const onTimeout = () => {
      cleanup()
      reject(new Error('SMTP connection timed out'))
    }
    const cleanup = () => {
      socket.off('data', onData)
      socket.off('error', onError)
      socket.off('timeout', onTimeout)
    }
    socket.on('data', onData)
    socket.on('error', onError)
    socket.on('timeout', onTimeout)
  })
}

async function sendSmtpCommand(
  socket: net.Socket | tls.TLSSocket,
  command: string,
  expectedPrefix: string
): Promise<string> {
  socket.write(`${command}\r\n`)
  const resp = await readSmtpResponse(socket)
  if (!resp.startsWith(expectedPrefix)) {
    throw new Error(`SMTP error on command: ${resp.trim()}`)
  }
  return resp
}

async function sendViaSmtp(
  config: SmtpConfig,
  to: string,
  subject: string,
  body: string,
  contentType: 'text/plain' | 'text/html' = 'text/plain'
): Promise<void> {
  let socket: net.Socket | tls.TLSSocket = config.secure
    ? tls.connect({ host: config.host, port: config.port, servername: config.host, timeout: 10000 })
    : net.connect({ host: config.host, port: config.port, timeout: 10000 })

  try {
    const greeting = await readSmtpResponse(socket)
    if (!greeting.startsWith('220')) {
      throw new Error(`Unexpected SMTP greeting: ${greeting.trim()}`)
    }

    await sendSmtpCommand(socket, 'EHLO finvault.local', '250')

    if (!config.secure) {
      await sendSmtpCommand(socket, 'STARTTLS', '220')
      socket = tls.connect({ socket, servername: config.host, timeout: 10000 })
      await sendSmtpCommand(socket, 'EHLO finvault.local', '250')
    }

    await sendSmtpCommand(socket, 'AUTH LOGIN', '334')
    await sendSmtpCommand(socket, Buffer.from(config.user, 'utf8').toString('base64'), '334')
    await sendSmtpCommand(socket, Buffer.from(config.pass, 'utf8').toString('base64'), '235')

    const envelopeFrom = config.user
    await sendSmtpCommand(socket, `MAIL FROM:<${envelopeFrom}>`, '250')
    await sendSmtpCommand(socket, `RCPT TO:<${to}>`, '250')
    await sendSmtpCommand(socket, 'DATA', '354')

    const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`
    const encodedBody = Buffer.from(body, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n').trimEnd()
    const message = [
      `From: ${config.from}`,
      `To: <${to}>`,
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      `Content-Type: ${contentType}; charset=UTF-8`,
      'Content-Transfer-Encoding: base64',
      '',
      encodedBody,
      '.'
    ].join('\r\n')

    await sendSmtpCommand(socket, message, '250')
    try {
      await sendSmtpCommand(socket, 'QUIT', '221')
    } catch {
      // ignore quit errors
    }
  } finally {
    socket.destroy()
  }
}

async function sendOtpHtmlEmail(options: {
  to: string
  subject: string
  title: string
  descriptionHtml: string
  code: string
  logLabel: string
}): Promise<{ delivered: boolean }> {
  const config = getSmtpConfig()
  const safeCode = escapeHtml(options.code)
  const htmlBody = `<!doctype html>
<html lang="vi">
  <body style="margin:0;padding:24px;background-color:#f4f7f6;font-family:Arial,Helvetica,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e5e7eb;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;background:#065f46;color:#ffffff;">
          <h1 style="margin:0;font-size:20px;line-height:1.3;">${escapeHtml(options.title)}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 16px;">Xin chào,</p>
          <p style="margin:0 0 20px;">${options.descriptionHtml}</p>
          <div style="margin:0 0 24px;padding:18px 24px;background-color:#ecfdf5;border:1px dashed #059669;border-radius:12px;text-align:center;">
            <span style="font-family:monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:#047857;">${safeCode}</span>
          </div>
          <p style="margin:0 0 12px;font-size:13px;color:#4b5563;">Mã xác nhận có hiệu lực trong <strong>10 phút</strong> và chỉ sử dụng được 1 lần.</p>
          <p style="margin:0;font-size:13px;color:#6b7280;">Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email và bảo mật tài khoản của bạn.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`

  if (!config) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[Auth Mailer] SMTP chưa cấu hình — ${options.logLabel} cho ${options.to}: ${options.code}`)
    }
    return { delivered: false }
  }

  await sendViaSmtp(config, options.to, options.subject, htmlBody, 'text/html')
  return { delivered: true }
}

export async function sendPasswordResetEmail(to: string, code: string): Promise<{ delivered: boolean }> {
  return sendOtpHtmlEmail({
    to,
    subject: '[FinVault] Mã xác nhận đặt lại mật khẩu',
    title: 'Đặt lại mật khẩu đăng nhập FinVault',
    descriptionHtml: 'Bạn vừa yêu cầu đặt lại mật khẩu đăng nhập ví điện tử <strong>FinVault</strong>. Nhập mã xác nhận bên dưới để tiếp tục:',
    code,
    logLabel: 'Mã đặt lại mật khẩu'
  })
}

export async function sendPinResetEmail(to: string, code: string): Promise<{ delivered: boolean }> {
  return sendOtpHtmlEmail({
    to,
    subject: '[FinVault] Mã xác nhận đặt lại mã PIN',
    title: 'Đặt lại mã PIN giao dịch FinVault',
    descriptionHtml: 'Bạn vừa yêu cầu đặt lại <strong>mã PIN giao dịch 6 số</strong> trên ví điện tử <strong>FinVault</strong>. Nhập mã xác nhận bên dưới để đặt PIN mới:',
    code,
    logLabel: 'Mã đặt lại PIN'
  })
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export async function sendSignUpVerificationEmail(
  to: string,
  fullName: string,
  code: string
): Promise<{ delivered: boolean }> {
  const config = getSmtpConfig()
  const subject = '[FinVault] Mã xác nhận đăng ký tài khoản'
  const safeName = escapeHtml(fullName || 'bạn')
  const safeCode = escapeHtml(code)
  const htmlBody = `<!doctype html>
<html lang="vi">
  <body style="margin:0;padding:24px;background-color:#f4f7f6;font-family:Arial,Helvetica,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e5e7eb;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;background:#065f46;color:#ffffff;">
          <h1 style="margin:0;font-size:20px;line-height:1.3;">Xác nhận đăng ký tài khoản FinVault</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 16px;">Xin chào <strong>${safeName}</strong>,</p>
          <p style="margin:0 0 20px;">Cảm ơn bạn đã đăng ký ví điện tử <strong>FinVault</strong>. Nhập mã xác nhận bên dưới vào trang đăng ký để hoàn tất tạo tài khoản:</p>
          <div style="margin:0 0 24px;padding:18px 24px;background-color:#ecfdf5;border:1px dashed #059669;border-radius:12px;text-align:center;">
            <span style="font-family:monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:#047857;">${safeCode}</span>
          </div>
          <p style="margin:0 0 12px;font-size:13px;color:#4b5563;">Mã xác nhận có hiệu lực trong <strong>10 phút</strong> và chỉ sử dụng được 1 lần.</p>
          <p style="margin:0;font-size:13px;color:#6b7280;">Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`

  if (!config) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[Auth Mailer] SMTP chưa cấu hình — Mã xác nhận đăng ký cho ${to}: ${code}`)
    }
    return { delivered: false }
  }

  await sendViaSmtp(config, to, subject, htmlBody, 'text/html')
  return { delivered: true }
}
