import type { Node } from 'web-tree-sitter';
import { stripStringQuotes, type GrammarTag } from '../parsing/queries.js';

export type EnvType = 'string' | 'number' | 'boolean';

const NUMBER_FN_JS = new Set([
  'parseInt',
  'parseFloat',
  'Number',
  'Number.parseInt',
  'Number.parseFloat'
]);
const BOOLEAN_FN_JS = new Set(['Boolean']);

const NUMBER_FN_PY = new Set(['int', 'float']);
const BOOLEAN_FN_PY = new Set(['bool']);

const MAX_PARENT_DEPTH = 4;
const MAX_PARENT_DEPTH_RUST = 8;

const EMPTY_SET = new Set<string>();
const NUMBER_FN_RUST = new Set(['parse']);
const RUST_NUMERIC_PRIMITIVES = new Set([
  'u8', 'u16', 'u32', 'u64', 'u128', 'usize',
  'i8', 'i16', 'i32', 'i64', 'i128', 'isize',
  'f32', 'f64'
]);

const NUMBER_FN_PHP = new Set(['intval', 'floatval']);
const BOOLEAN_FN_PHP = new Set(['boolval']);

const NUMBER_FN_GO = new Set(['Atoi', 'ParseInt', 'ParseFloat']);
const BOOLEAN_FN_GO = new Set(['ParseBool']);

const NUMBER_FN_JAVA = new Set([
  'parseInt', 'parseDouble', 'parseFloat', 'parseLong', 'parseShort',
  'Integer.parseInt', 'Integer.valueOf',
  'Long.parseLong', 'Long.valueOf',
  'Double.parseDouble', 'Double.valueOf',
  'Float.parseFloat', 'Float.valueOf',
  'Short.parseShort', 'Short.valueOf'
]);
const BOOLEAN_FN_JAVA = new Set([
  'parseBoolean',
  'Boolean.parseBoolean', 'Boolean.valueOf'
]);
const JAVA_EQUALS_METHODS = new Set(['equals', 'equalsIgnoreCase']);

const NUMBER_FN_CSHARP = new Set([
  'ToInt32', 'ToInt64', 'ToInt16', 'ToDouble', 'ToSingle', 'ToDecimal',
  'Convert.ToInt32', 'Convert.ToInt64', 'Convert.ToInt16', 'Convert.ToDouble', 'Convert.ToSingle', 'Convert.ToDecimal',
  'int.Parse', 'int.TryParse', 'Int32.Parse', 'Int32.TryParse',
  'long.Parse', 'long.TryParse', 'Int64.Parse', 'Int64.TryParse',
  'short.Parse', 'short.TryParse', 'Int16.Parse', 'Int16.TryParse',
  'double.Parse', 'double.TryParse', 'Double.Parse', 'Double.TryParse',
  'float.Parse', 'float.TryParse', 'Single.Parse', 'Single.TryParse',
  'decimal.Parse', 'decimal.TryParse', 'Decimal.Parse', 'Decimal.TryParse'
]);
const BOOLEAN_FN_CSHARP = new Set([
  'ToBoolean', 'Convert.ToBoolean',
  'bool.Parse', 'bool.TryParse', 'Boolean.Parse', 'Boolean.TryParse'
]);

const NUMBER_FN_CPP = new Set([
  'atoi', 'atof', 'atol', 'strtol', 'strtod', 'strtof', 'stoi', 'stod', 'stof'
]);

export class TypeInferenceEngine {
  infer(refNode: Node, defaultValueNode: Node | null, tag: GrammarTag): EnvType {
    switch (tag) {
      case 'python': {
        const ctx = this.inferPython(refNode);
        if (ctx !== 'string') {
          return ctx;
        }
        return this.inferFromDefaultValue(defaultValueNode) ?? 'string';
      }
      case 'ruby': {
        const ctx = this.inferRuby(refNode);
        if (ctx !== 'string') {
          return ctx;
        }
        return this.inferFromDefaultValue(defaultValueNode) ?? 'string';
      }
      case 'php': {
        const ctx = this.inferGeneric(refNode, NUMBER_FN_PHP, BOOLEAN_FN_PHP);
        if (ctx !== 'string') {
          return ctx;
        }
        return this.inferFromDefaultValue(defaultValueNode) ?? 'string';
      }
      case 'rust':
        return this.inferGeneric(refNode, NUMBER_FN_RUST, EMPTY_SET, MAX_PARENT_DEPTH_RUST);
      case 'go':
        return this.inferGeneric(refNode, NUMBER_FN_GO, BOOLEAN_FN_GO);
      case 'java':
        return this.inferGeneric(refNode, NUMBER_FN_JAVA, BOOLEAN_FN_JAVA);
      case 'c-sharp':
        return this.inferGeneric(refNode, NUMBER_FN_CSHARP, BOOLEAN_FN_CSHARP);
      case 'cpp':
        return this.inferGeneric(refNode, NUMBER_FN_CPP, EMPTY_SET);
      default: {
        const ctx = this.inferJsTs(refNode);
        if (ctx !== 'string') {
          return ctx;
        }
        return this.inferFromDefaultValue(defaultValueNode) ?? 'string';
      }
    }
  }

  private inferGeneric(
    refNode: Node,
    numFns: Set<string>,
    boolFns: Set<string>,
    maxDepth = MAX_PARENT_DEPTH
  ): EnvType {
    let node: Node | null = refNode.parent;
    for (let depth = 0; depth < maxDepth && node; depth++, node = node.parent) {
      const t = node.type;

      if (
        t === 'call_expression' ||
        t === 'function_call_expression' ||
        t === 'method_invocation' ||
        t === 'invocation_expression'
      ) {
        if (t === 'method_invocation') {
          const objNode = node.childForFieldName('object');
          const nameNode = node.childForFieldName('name');
          const methodName = nameNode?.text ?? '';
          if (JAVA_EQUALS_METHODS.has(methodName)) {
            if (this.hasBooleanEqualsOperand(node, objNode, refNode)) {
              return 'boolean';
            }
            continue;
          }
          const qualified = objNode ? `${objNode.text}.${methodName}` : methodName;
          if (this.matchesCallSet(qualified, methodName, numFns)) {
            return 'number';
          }
          if (this.matchesCallSet(qualified, methodName, boolFns)) {
            return 'boolean';
          }
          continue;
        }

        const fnNode = node.childForFieldName('function') || node.childForFieldName('name');
        if (fnNode) {
          if (t === 'call_expression' && fnNode.type === 'generic_function') {
            const innerName = this.extractFunctionName(fnNode);
            if (innerName === 'parse') {
              const turboType = this.inferRustTurbofishType(fnNode);
              if (turboType) {
                return turboType;
              }
            }
          }
          const qualified = fnNode.text;
          const unqualified = this.extractFunctionName(fnNode) ?? '';
          if (this.matchesCallSet(qualified, unqualified, numFns)) {
            return 'number';
          }
          if (this.matchesCallSet(qualified, unqualified, boolFns)) {
            return 'boolean';
          }
        }
      }

      if (t === 'binary_expression') {
        const op = this.binaryOp(node);
        if (op === '==' || op === '!=' || op === '===' || op === '!==') {
          const left = node.childForFieldName('left');
          const right = node.childForFieldName('right');
          const other = this.otherOperand(refNode, left, right);
          if (this.isBooleanLiteralNode(other)) {
            return 'boolean';
          }
        }
      }

      if (t === 'cast_expression') {
        const typeNode = node.childForFieldName('type');
        if (typeNode) {
          const typeName = typeNode.text.toLowerCase();
          if (
            typeName.includes('int') ||
            typeName.includes('float') ||
            typeName.includes('double') ||
            typeName.includes('long')
          ) {
            return 'number';
          }
          if (typeName.includes('bool') || typeName.includes('boolean')) {
            return 'boolean';
          }
        }
      }
    }
    return 'string';
  }

  private matchesCallSet(qualified: string, unqualified: string, set: Set<string>): boolean {
    if (set.size === 0) {
      return false;
    }
    if ((qualified && set.has(qualified)) || (unqualified && set.has(unqualified))) {
      return true;
    }
    if (qualified.includes('.')) {
      const lastTwo = qualified.split('.').slice(-2).join('.');
      if (set.has(lastTwo)) {
        return true;
      }
    }
    return false;
  }

  private hasBooleanEqualsOperand(
    invocation: Node,
    objNode: Node | null,
    refNode: Node
  ): boolean {
    if (objNode && !this.contains(objNode, refNode) && this.isBooleanLiteralNode(objNode)) {
      return true;
    }
    const args = invocation.childForFieldName('arguments');
    if (args) {
      for (const child of args.namedChildren) {
        if (child && !this.contains(child, refNode) && this.isBooleanLiteralNode(child)) {
          return true;
        }
      }
    }
    return false;
  }

  private inferRustTurbofishType(genericFn: Node): EnvType | null {
    const typeArgs = genericFn.childForFieldName('type_arguments');
    if (!typeArgs) {
      return null;
    }
    const first = typeArgs.namedChildren[0];
    const targetType = (first ? first.text : typeArgs.text.replace(/^<|>$/g, '')).trim();
    if (targetType === 'bool') {
      return 'boolean';
    }
    if (RUST_NUMERIC_PRIMITIVES.has(targetType)) {
      return 'number';
    }
    return 'string';
  }

  private extractFunctionName(fnNode: Node): string | null {
    if (fnNode.type === 'generic_function') {
      const inner = fnNode.childForFieldName('function');
      return inner ? this.extractFunctionName(inner) : null;
    }
    if (fnNode.type === 'identifier') {
      return fnNode.text;
    }
    if (
      fnNode.type === 'field_expression' ||
      fnNode.type === 'selector_expression' ||
      fnNode.type === 'member_expression' ||
      fnNode.type === 'member_access_expression'
    ) {
      const field =
        fnNode.childForFieldName('field') ||
        fnNode.childForFieldName('property') ||
        fnNode.childForFieldName('name');
      return field ? field.text : null;
    }
    if (
      fnNode.type === 'scoped_identifier' ||
      fnNode.type === 'qualified_identifier' ||
      fnNode.type === 'qualified_name'
    ) {
      const name =
        fnNode.childForFieldName('name') ||
        (fnNode.namedChildren.length > 0
          ? fnNode.namedChildren[fnNode.namedChildren.length - 1]
          : null);
      return name ? name.text : null;
    }
    return fnNode.text;
  }

  private inferRuby(refNode: Node): EnvType {
    let node: Node | null = refNode.parent;
    for (let depth = 0; depth < MAX_PARENT_DEPTH && node; depth++, node = node.parent) {
      const t = node.type;
      if (t === 'call') {
        const methodNode = node.childForFieldName('method');
        if (methodNode && (methodNode.text === 'to_i' || methodNode.text === 'to_f')) {
          return 'number';
        }
      }
      if (t === 'binary') {
        const op = this.binaryOp(node);
        if (op === '==' || op === '!=') {
          const left = node.childForFieldName('left');
          const right = node.childForFieldName('right');
          const other = this.otherOperand(refNode, left, right);
          if (this.isBooleanLiteralNode(other)) {
            return 'boolean';
          }
        }
      }
    }
    return 'string';
  }

  aggregate(existing: EnvType | undefined, next: EnvType): EnvType {
    if (existing === undefined) {
      return next;
    }
    return this.precedence(existing, next);
  }

  placeholderFor(type: EnvType): string {
    switch (type) {
      case 'number':
        return '0';
      case 'boolean':
        return 'false';
      default:
        return '""';
    }
  }

  private precedence(a: EnvType, b: EnvType): EnvType {
    const rank = (t: EnvType): number => (t === 'boolean' ? 2 : t === 'number' ? 1 : 0);
    return rank(a) >= rank(b) ? a : b;
  }

  private inferJsTs(refNode: Node): EnvType {
    let node: Node | null = refNode.parent;
    for (let depth = 0; depth < MAX_PARENT_DEPTH && node; depth++, node = node.parent) {
      const t = node.type;
      if (t === 'call_expression') {
        const callee = node.childForFieldName('function');
        const fullName = callee ? callee.text : '';
        const memberName = callee ? this.extractFunctionName(callee) ?? '' : '';
        if (NUMBER_FN_JS.has(fullName) || NUMBER_FN_JS.has(memberName)) {
          return 'number';
        }
        if (BOOLEAN_FN_JS.has(fullName) || BOOLEAN_FN_JS.has(memberName)) {
          return 'boolean';
        }
        continue;
      }
      if (t === 'unary_expression') {
        const op = this.unaryOp(node);
        if (op === '+') {
          return 'number';
        }
        continue;
      }
      if (t === 'binary_expression') {
        const op = this.binaryOp(node);
        const left = node.childForFieldName('left');
        const right = node.childForFieldName('right');
        if (op === '===' || op === '!==' || op === '==' || op === '!=') {
          const other = this.otherOperand(refNode, left, right);
          if (this.isBooleanLiteralNode(other)) {
            return 'boolean';
          }
        } else if (op === '||' || op === '??') {
          if (left && right && this.contains(left, refNode)) {
            const litType = this.literalType(right);
            if (litType === 'number' || litType === 'boolean') {
              return litType;
            }
          }
        }
        continue;
      }
    }
    return 'string';
  }

  private inferPython(refNode: Node): EnvType {
    let node: Node | null = refNode.parent;
    for (let depth = 0; depth < MAX_PARENT_DEPTH && node; depth++, node = node.parent) {
      const t = node.type;
      if (t === 'call') {
        const fn = node.childForFieldName('function');
        const name = fn ? fn.text : '';
        if (NUMBER_FN_PY.has(name)) {
          return 'number';
        }
        if (BOOLEAN_FN_PY.has(name)) {
          return 'boolean';
        }
        continue;
      }
      if (t === 'comparison_operator') {
        const other = this.pythonComparisonOther(node, refNode);
        if (this.isBooleanLiteralNode(other)) {
          return 'boolean';
        }
        continue;
      }
      if (t === 'unary_operator') {
        const op = this.unaryOp(node);
        if (op === '+' || op === '-') {
          return 'number';
        }
        continue;
      }
    }
    return 'string';
  }

  private inferFromDefaultValue(node: Node | null): EnvType | null {
    if (!node) {
      return null;
    }
    let target: Node | null = node;
    if (target.type === 'argument') {
      const named = target.namedChildren;
      target = named.length > 0 ? named[named.length - 1] : null;
    } else if (target.type === 'assignment_pattern') {
      target = target.childForFieldName('right');
    }
    if (!target) {
      return null;
    }
    const t = target.type;
    if (t === 'integer' || t === 'float' || t === 'number') {
      return 'number';
    }
    if (
      t === 'true' ||
      t === 'false' ||
      t === 'True' ||
      t === 'False' ||
      t === 'TRUE' ||
      t === 'FALSE' ||
      t === 'boolean'
    ) {
      return 'boolean';
    }
    if (
      t === 'string' ||
      t === 'string_literal' ||
      t === 'encapsed_string' ||
      t === 'interpreted_string_literal' ||
      t === 'raw_string_literal' ||
      t === 'simple_symbol'
    ) {
      if (this.isBooleanLiteralNode(target)) {
        return 'boolean';
      }
      return 'string';
    }
    return null;
  }

  private isBooleanLiteralNode(node: Node | null): boolean {
    if (!node) {
      return false;
    }
    const raw = node.text.trim();
    if (/^(true|false)$/i.test(raw)) {
      return true;
    }
    if (raw.length >= 2) {
      const last = raw.charAt(raw.length - 1);
      if (last === '"' || last === "'" || last === '`' || raw.startsWith('r#')) {
        const unquoted = stripStringQuotes(raw).trim();
        return /^(true|false)$/i.test(unquoted);
      }
    }
    return false;
  }

  private unaryOp(node: Node): string | null {
    for (const child of node.children) {
      if (child && !child.isNamed) {
        return child.type;
      }
    }
    return null;
  }

  private binaryOp(node: Node): string | null {
    const opNode = node.childForFieldName('operator');
    if (opNode) {
      return opNode.type;
    }
    for (const child of node.children) {
      if (child && !child.isNamed) {
        return child.type;
      }
    }
    return null;
  }

  private otherOperand(ref: Node, left: Node | null, right: Node | null): Node | null {
    if (!left || !right) {
      return null;
    }
    if (this.contains(left, ref)) {
      return right;
    }
    if (this.contains(right, ref)) {
      return left;
    }
    return null;
  }

  private contains(outer: Node, inner: Node): boolean {
    return inner.startIndex >= outer.startIndex && inner.endIndex <= outer.endIndex;
  }

  private literalType(node: Node): EnvType | null {
    const t = node.type;
    if (t === 'number') {
      return 'number';
    }
    if (t === 'string' || t === 'template_string') {
      return 'string';
    }
    if (t === 'true' || t === 'false') {
      return 'boolean';
    }
    return null;
  }

  private pythonComparisonOther(cmp: Node, ref: Node): Node | null {
    for (const child of cmp.namedChildren) {
      if (!child) {
        continue;
      }
      if (this.contains(child, ref)) {
        continue;
      }
      const t = child.type;
      if (t === 'string' || t === 'true' || t === 'false' || t === 'True' || t === 'False') {
        return child;
      }
    }
    return null;
  }
}
