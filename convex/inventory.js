import { internalMutationGeneric } from "convex/server";
import { v } from "convex/values";

// One shared inventory list, accessible only through the token-protected HTTP route.
export const save = internalMutationGeneric({
  args: { names: v.array(v.string()) },
  handler: async (ctx, {names}) => {
    const row = await ctx.db.query("inventory").unique();
    const saved = new Map((row?.names ?? []).map(name => [name.toLowerCase(),name]));
    for (const name of names) if (!saved.has(name.toLowerCase())) saved.set(name.toLowerCase(),name);
    if (saved.size > 200) return null;
    const list = [...saved.values()].sort((a,b) => a.localeCompare(b));
    if (names.length && saved.size !== (row?.names.length ?? 0)) {
      if (row) await ctx.db.patch(row._id,{names:list});
      else await ctx.db.insert("inventory",{names:list});
    }
    return list;
  }
});
