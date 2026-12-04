// ============================================================================
// routes/campaigns.routes.js
// ----------------------------------------------------------------------------
// Route definitions for Broadcast Campaigns.
// ============================================================================

import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { validate } from '../middleware/validate.js';
import { idParamSchema } from '../validators/common.schema.js';
import {
    listCampaigns,
    createCampaign,
    sendCampaign,
    createCampaignSchema,
} from '../controllers/campaigns.controller.js';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/', listCampaigns);
router.post('/', validate(createCampaignSchema), createCampaign);
router.post('/:id/send', validate(idParamSchema, 'params'), sendCampaign);

export default router;
