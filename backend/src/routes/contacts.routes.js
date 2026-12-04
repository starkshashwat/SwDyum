// ============================================================================
// routes/contacts.routes.js
// ----------------------------------------------------------------------------
// Route definitions for unified 360-degree Contact CRM & universal entity tags.
// ============================================================================

import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { validate } from '../middleware/validate.js';
import {
    listContacts,
    getContactDossier,
    addEntityTag,
    removeEntityTag,
    addEntityTagSchema,
} from '../controllers/contacts.controller.js';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/', listContacts);
router.post('/:entityType/:entityId/tags', validate(addEntityTagSchema), addEntityTag);
router.delete('/:entityType/:entityId/tags/:tagId', removeEntityTag);
router.get('/:key', getContactDossier);

export default router;
