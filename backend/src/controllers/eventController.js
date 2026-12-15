import { eventRepository } from '../repositories/eventRepository.js';

export function listEvents(req, res) {
  const query = req.validatedQuery || {};
  const result = eventRepository.query(query);
  res.json({
    success: true,
    data: result.items,
    pagination: {
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    },
  });
}

export function getEventById(req, res) {
  const event = eventRepository.getById(req.params.eventId);
  if (!event) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_EVENT',
        message: `Event ${req.params.eventId} was not found in the bounded event buffer.`,
      },
    });
  }
  return res.json({
    success: true,
    data: event,
  });
}
