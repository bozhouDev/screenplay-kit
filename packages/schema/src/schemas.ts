import breakdownDocumentSchema from '../schemas/breakdown-document.schema.json' with { type: 'json' };
import doodSchema from '../schemas/dood.schema.json' with { type: 'json' };
import stripboardSchema from '../schemas/stripboard.schema.json' with { type: 'json' };

export const BREAKDOWN_DOCUMENT_SCHEMA = breakdownDocumentSchema;
export const STRIPBOARD_SCHEMA = stripboardSchema;
export const DOOD_SCHEMA = doodSchema;

export const OSBS_SCHEMAS = {
  breakdownDocument: BREAKDOWN_DOCUMENT_SCHEMA,
  stripboard: STRIPBOARD_SCHEMA,
  dood: DOOD_SCHEMA,
} as const;
