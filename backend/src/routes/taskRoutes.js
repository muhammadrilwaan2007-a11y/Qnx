import { Router } from 'express';
import { getTaskById, getTasks } from '../controllers/taskController.js';

const router = Router();

router.get('/tasks', getTasks);
router.get('/tasks/:taskId', getTaskById);

export default router;
