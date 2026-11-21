import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isWpAccessBlocked } from "./wp-access.ts";
Deno.test("403 is blocked", () => assertEquals(isWpAccessBlocked(403), true));
Deno.test("401 is blocked", () => assertEquals(isWpAccessBlocked(401), true));
Deno.test("Cloudflare block page is blocked", () => assertEquals(isWpAccessBlocked(200, "Sorry, you have been blocked"), true));
Deno.test("404 is not blocked", () => assertEquals(isWpAccessBlocked(404), false));
Deno.test("500 is not blocked", () => assertEquals(isWpAccessBlocked(500), false));
