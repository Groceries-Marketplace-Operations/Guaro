import type { Prisma } from '@prisma/client';

function isObject(value: Prisma.JsonValue): value is Prisma.JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function dictionaryReport(report: Prisma.JsonValue): Prisma.JsonValue {
  if (!isObject(report) || !Array.isArray(report.families)) return report;
  return {
    ...report,
    families: report.families.map(family => {
      if (!isObject(family) || !Array.isArray(family.variants)) return family;
      return {
        ...family,
        variants: family.variants.map(variant => {
          // Older readers marked both validated templates as didi_standard. Only
          // promotions had 14 columns; prices used six. Preserve the observed header.
          if (isObject(variant) && variant.format === 'didi_standard' && variant.delimiter === '|' &&
              !variant.sheet && Array.isArray(variant.columns) && variant.columns.length === 14) {
            return { ...variant, format: 'didi_promotions' };
          }
          return variant;
        }),
      };
    }),
  };
}
