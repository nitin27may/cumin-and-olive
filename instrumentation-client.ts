import { z } from "zod";

/**
 * Zod compiles object parsers with `new Function` when it can. The page policy forbids eval, and even Zod's guarded
 * probe for it is reported as a violation, so turn the compiler off before any schema is built. Browser only.
 */
z.config({ jitless: true });
