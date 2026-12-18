import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

/** Follow the actual import binding, including aliases and namespace imports.
 * A local class with the same name is unrelated. */
function constructedName(node: ESTree.Node, specifier: ESTree.ImportDeclarationSpecifier) {
  const path: string[] = [];
  if (specifier.type === "ImportSpecifier") {
    const name = specifier.imported;
    path.push(name.type === "Identifier" ? name.name : name.value);
  }
  let use = node.parent;
  while (use?.type === "MemberExpression" && use.object === node) {
    if (use.property.type === "Identifier" && !use.computed) path.push(use.property.name);
    else if (use.property.type === "Literal" && typeof use.property.value === "string") path.push(use.property.value);
    else return;
    node = use;
    use = node.parent;
  }

  if (use?.type === "CallExpression" && use.callee === node && path.at(-1) === "make") {
    path.pop();
  } else if (use?.type !== "NewExpression" || use.callee !== node) {
    return;
  }

  return path;
}

export const realDatabaseErrorsRule = defineRule({
  meta: {
    type: "problem",
    messages: {
      fabricated: "Exercise a failing query on Database.layer. A constructed error cannot verify what the driver actually returns.",
    },
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        const source = node.source.value;
        if (!/^(?:effect\/sql(?:\/SqlError)?|drizzle-orm(?:\/.*)?)$/u.test(source)) return;

        for (const specifier of node.specifiers) {
          const [variable] = context.sourceCode.getDeclaredVariables(specifier);
          if (!variable) continue;
          for (const { identifier } of variable.references) {
            const path = constructedName(identifier, specifier);
            if (!path) continue;
            if (source === "effect/sql" && path[0] !== "SqlError") continue;
            if (source.startsWith("drizzle-orm") && !path.at(-1)?.endsWith("Error")) continue;
            context.report({ node: identifier, messageId: "fabricated" });
          }
        }
      },
    };
  },
});
