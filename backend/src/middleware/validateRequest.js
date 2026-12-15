export function validateRequest({ body, query, params } = {}) {
  return (req, res, next) => {
    try {
      if (params) {
        const parsedParams = params.safeParse(req.params);
        if (!parsedParams.success) {
          return res.status(400).json({
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid route parameters.',
              details: parsedParams.error.issues,
            },
          });
        }
        req.params = parsedParams.data;
      }

      if (query) {
        const parsedQuery = query.safeParse(req.query);
        if (!parsedQuery.success) {
          return res.status(400).json({
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid query parameters.',
              details: parsedQuery.error.issues,
            },
          });
        }
        req.validatedQuery = parsedQuery.data;
      }

      if (body) {
        const parsedBody = body.safeParse(req.body);
        if (!parsedBody.success) {
          return res.status(400).json({
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid request body.',
              details: parsedBody.error.issues,
            },
          });
        }
        req.validatedBody = parsedBody.data;
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}
