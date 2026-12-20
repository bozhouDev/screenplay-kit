# `@screenplay-kit/schema`

Open Script Breakdown Standard (**OSBS v1.0**) — JSON Schemas (Draft 2020-12), TypeScript types, 15-department taxonomy constants, 4-color stripboard & Movie Magic Scheduling (MMS) palettes, Cast DOOD status codes, Final Draft `<TagData>` bidirectional category mappings, and zero-dependency runtime validators.

## Exports

- **Validators**: `validateBreakdownDocument`, `validateStripboard`, `validateDood`
- **15-Department Taxonomy**: `DEPARTMENT_CODES`, `DEPARTMENTS`, `DEPARTMENT_FAMILIES`, `isDepartmentCode`, `getDepartmentMeta`, `getDepartmentsByFamily`
- **4-Color Stripboard & DOOD**: `STRIP_TYPES`, `STRIP_META`, `OPTIMIZE_STRATEGIES`, `resolveStripType`, `DOOD_DAY_CODES`, `DOOD_CODE_META`, `isStripType`, `isDoodDayCode`
- **Final Draft `<TagData>` Mappings**: `FDX_XML_LIMITS`, `DEPT_TO_FDX_CATEGORY`, `FDX_CATEGORY_TO_DEPT`, `mapFdxCategoryNameToDepartment`
- **JSON Schemas (Draft 2020-12)**: `BREAKDOWN_DOCUMENT_SCHEMA`, `STRIPBOARD_SCHEMA`, `DOOD_SCHEMA`, `OSBS_SCHEMAS`, plus raw files under `@screenplay-kit/schema/schemas/*.schema.json`

## License

MIT — Maintained by [ScriptBreakdown.app](https://scriptbreakdown.app).
