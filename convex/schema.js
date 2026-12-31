import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
export default defineSchema({inventory:defineTable({names:v.array(v.string())})});
