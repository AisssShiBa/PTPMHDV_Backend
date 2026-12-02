import 'dotenv/config'
import http from 'node:http'
import app, { notificationSocketProxy } from './app'
import { validateGatewayKeys } from './utils/gatewayToken'

validateGatewayKeys()
const PORT = process.env.PORT || 3000
const server = http.createServer(app)
// WebSocket-only clients may upgrade before Express can register HPM's listener.
server.on('upgrade', notificationSocketProxy.upgrade)
server.listen(PORT, () => console.log(`API Gateway running on port ${PORT}`))
