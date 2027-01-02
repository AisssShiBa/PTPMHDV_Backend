import { Router } from 'express'
import multer from 'multer'
import * as profileController from '../controllers/profile.controller'
import * as kycController from '../controllers/kyc.controller'
import * as lookupController from '../controllers/lookup.controller'
import { validate } from '../middlewares/validate'
import * as schema from '../validations/user.validation'
import { idSchema } from '../validations/common'

const router = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 2, fields: 1, fieldSize: 200, parts: 4 } })
const documents = upload.fields([{ name: 'front', maxCount: 1 }, { name: 'back', maxCount: 1 }, { name: 'document', maxCount: 1 }])

router.post('/', validate(schema.createUserSchema), profileController.createUser)
router.get('/', validate(schema.listUsersSchema), profileController.getUsers)
router.get('/lookup', lookupController.lookupUser)
router.post('/kyc/documents', kycController.authorizeMyKyc, documents, kycController.submitKyc)
router.get('/me', profileController.getMe)
router.get('/me/kyc', kycController.getMyKyc)
router.post('/me/kyc', kycController.authorizeMyKyc, documents, kycController.submitKyc)
router.post('/me/kyc/tier2-request', kycController.authorizeMyKyc, validate(schema.requestTier2Schema), kycController.requestTier2)
router.get('/by-auth/:authUserId', validate(schema.byAuthSchema), profileController.getUserByAuthUserId)
router.put('/by-auth/:authUserId', validate(schema.updateByAuthSchema), profileController.updateUser)
router.post('/by-auth/:authUserId/kyc', validate(schema.byAuthSchema), kycController.authorizeKyc, documents, kycController.submitKyc)
router.get('/by-auth/:authUserId/kyc/document', validate(schema.byAuthSchema), kycController.authorizeKyc, kycController.getKycDocument)
router.get('/:id', validate(idSchema), profileController.getUserById)
router.put('/:id', validate(schema.updateUserSchema), profileController.updateUser)
router.post('/:id/kyc', validate(idSchema), kycController.authorizeKyc, documents, kycController.submitKyc)
router.get('/:id/kyc/document', validate(idSchema), kycController.authorizeKyc, kycController.getKycDocument)
router.patch('/:id/kyc-status', validate(schema.updateKycStatusSchema), kycController.updateKycStatus)
router.patch('/:id/kyc-tier', validate(schema.updateKycTierSchema), kycController.changeKycTier)
router.get('/:id/kyc/documents', validate(idSchema), kycController.getKycDocuments)

export default router
