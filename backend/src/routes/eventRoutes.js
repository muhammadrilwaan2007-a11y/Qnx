import { Router } from 'express';
import { getEventById, listEvents } from '../controllers/eventController.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { EventQuerySchema } from '../schemas/eventSchema.js';

const router = Router();

router.get('/events', validateRequest({ query: EventQuerySchema }), listEvents);
router.get('/events/:eventId', getEventById);

export default router;
