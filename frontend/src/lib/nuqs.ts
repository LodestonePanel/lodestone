import { createLoader, parseAsStringLiteral } from "nuqs/server";

export const adminTabParser = parseAsStringLiteral(["services", "nodes"] as const).withDefault(
  "services",
);

export const loadAdminTab = createLoader({ tab: adminTabParser });
