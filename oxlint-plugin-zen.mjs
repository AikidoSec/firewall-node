function unwrapTypeScriptExpression(node) {
  while (
    node.type === "TSAsExpression" ||
    node.type === "TSTypeAssertion" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression"
  ) {
    node = node.expression;
  }
  return node;
}

function findConditionViolation(expression, enclosingOperator) {
  const node = unwrapTypeScriptExpression(expression);

  if (node.type === "LogicalExpression") {
    let operator = node.operator;
    if (operator === "??") {
      operator = enclosingOperator;
    }
    if (enclosingOperator && operator !== enclosingOperator) {
      return "Do not mix && and || in an if condition.";
    }
    return (
      findConditionViolation(node.left, operator) ??
      findConditionViolation(node.right, operator)
    );
  }

  if (node.type === "UnaryExpression" && node.operator === "!") {
    const operand = unwrapTypeScriptExpression(node.argument);
    const isAndOr = operand.operator === "&&" || operand.operator === "||";
    if (operand.type === "LogicalExpression" && isAndOr) {
      return "Do not negate an && or || expression in an if condition.";
    }
    return findConditionViolation(operand, enclosingOperator);
  }
}

export default {
  meta: { name: "zen" },
  rules: {
    "braced-if-exit": {
      create(context) {
        return {
          IfStatement(node) {
            for (const branch of [node.consequent, node.alternate]) {
              if (
                branch?.type === "ContinueStatement" ||
                branch?.type === "ReturnStatement"
              ) {
                context.report({
                  node: branch,
                  message:
                    "Do not use return or continue without braces in an if branch.",
                });
              }
            }
          },
        };
      },
    },
    "simple-if-condition": {
      create(context) {
        return {
          IfStatement(node) {
            const message = findConditionViolation(node.test);
            if (message) {
              const { line, column } = node.loc.start;
              context.report({
                loc: {
                  start: { line, column },
                  end: { line, column: column + 2 },
                },
                message,
              });
            }
          },
        };
      },
    },
  },
};
