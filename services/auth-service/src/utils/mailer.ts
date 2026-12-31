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

async function sendViaSmtp(config: SmtpConfig, to: string, subject: string, textBody: string): Promise<void> {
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
    const message = [
      `From: ${config.from}`,
      `To: <${to}>`,
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      textBody,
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

export async function sendPasswordResetEmail(to: string, code: string): Promise<{ delivered: boolean }> {
  const config = getSmtpConfig()
  const subject = '[FinVault] Mã xác nhận đặt lại mật khẩu'
  const body = [
    'Xin chào,',
    '',
    `Mã xác nhận đặt lại mật khẩu FinVault của bạn là: ${code}`,
    '',
    'Mã có hiệu lực trong 10 phút và chỉ sử dụng được 1 lần.',
    'Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.',
    '',
    'Trân trọng,',
    'Đội ngũ FinVault'
  ].join('\r\n')

  if (!config) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[Auth Mailer] SMTP chưa cấu hình — Mã đặt lại mật khẩu cho ${to}: ${code}`)
    }
    return { delivered: false }
  }

  await sendViaSmtp(config, to, subject, body)
  return { delivered: true }
}

export async function sendSignUpVerificationEmail(to: string, code: string): Promise<{ delivered: boolean }> {
  const config = getSmtpConfig()
  const subject = '[FinVault] Mã xác thực email đăng ký tài khoản'
  const body = [
    'Xin chào,',
    '',
    `Mã xác thực email đăng ký tài khoản FinVault của bạn là: ${code}`,
    '',
    'Mã có hiệu lực trong 10 phút và chỉ sử dụng được 1 lần.',
    'Nếu bạn không thực hiện đăng ký tài khoản, vui lòng bỏ qua email này.',
    '',
    'Trân trọng,',
    'Đội ngũ FinVault'
  ].join('\r\n')

  if (!config) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[Auth Mailer] SMTP chưa cấu hình — Mã xác thực đăng ký cho ${to}: ${code}`)
    }
    return { delivered: false }
  }

  await sendViaSmtp(config, to, subject, body)
  return { delivered: true }
}
