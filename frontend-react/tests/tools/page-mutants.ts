import ts from 'typescript';
import type { Plugin } from 'vite';

/**
 * 在内存中逐处改坏页面，用来检验页面测试能否发现问题；源文件不会被修改。
 * 运行方式见 run-page-mutations.mjs。
 */
export interface Mutant {
  kind: string;
  line: number;
  start: number;
  end: number;
  text: string;
  original: string;
}

const swaps: Partial<Record<ts.SyntaxKind, string>> = {
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: '!==',
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: '===',
  [ts.SyntaxKind.EqualsEqualsToken]: '!=',
  [ts.SyntaxKind.ExclamationEqualsToken]: '==',
  [ts.SyntaxKind.AmpersandAmpersandToken]: '||',
  [ts.SyntaxKind.BarBarToken]: '&&',
  [ts.SyntaxKind.GreaterThanToken]: '<=',
  [ts.SyntaxKind.LessThanToken]: '>='
};

export const findMutants = (source: string): Mutant[] => {
  const mutants: Mutant[] = [];
  const file = ts.createSourceFile('page.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const textOf = (node: ts.Node) => node.getText(file);
  const at = (kind: string, node: ts.Node, text: string) => {
    const start = node.getStart(file);
    const end = node.getEnd();
    mutants.push({
      kind,
      start,
      end,
      text,
      line: source.slice(0, start).split('\n').length,
      original: source.slice(start, end).replace(/\s+/g, ' ')
    });
  };

  const attributeOf = (node: ts.Node) => {
    for (let parent = node.parent; parent; parent = parent.parent) if (ts.isJsxAttribute(parent)) return textOf(parent.name);
    return undefined;
  };
  const isRule = (node: ts.Node) => ts.isArrayLiteralExpression(node.parent) && attributeOf(node) === 'rules';

  const visitAttribute = (node: ts.JsxAttribute) => {
    const name = textOf(node.name);
    const tag = textOf((node.parent.parent as ts.JsxOpeningLikeElement).tagName);
    if (/^on[A-Z]/.test(name)) at('操作事件', node, '');
    else if (name === 'disabled' && node.initializer) at('禁用条件', node, '');
    else if (name === 'name' && tag === 'Form.Item' && node.initializer && ts.isStringLiteral(node.initializer))
      at('绑定字段', node.initializer, `"${node.initializer.text}X"`);
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node)) visitAttribute(node);
    if ((ts.isObjectLiteralExpression(node) || ts.isArrowFunction(node)) && isRule(node)) {
      at('校验规则', node, '{}');
      return;
    }
    if (ts.isPropertyAssignment(node)) {
      const name = textOf(node.name);
      if (name === 'dataIndex' && ts.isStringLiteral(node.initializer)) at('表格列', node.initializer, `'${node.initializer.text}X'`);
      if (name === 'value' && /\.value$/.test(textOf(node.initializer)))
        at('选项取值', node.initializer, textOf(node.initializer).replace(/\.value$/, '.label'));
      if (/^on[A-Z]/.test(name)) at('操作事件', node, `${name}: undefined`);
    }
    if (ts.isCallExpression(node)) {
      if (/^auth\.has(Permi|Role)Or$/.test(textOf(node.expression))) at('按钮权限', node, 'true');
      const [first] = node.arguments;
      if (/^set[A-Z]\w*$/.test(textOf(node.expression)) && first) {
        if (first.kind === ts.SyntaxKind.TrueKeyword) at('开关取值', first, 'false');
        if (first.kind === ts.SyntaxKind.FalseKeyword) at('开关取值', first, 'true');
      }
    }
    if (ts.isIfStatement(node)) at('判断条件', node.expression, `!(${textOf(node.expression)})`);
    if (ts.isConditionalExpression(node)) at('判断条件', node.condition, `!(${textOf(node.condition)})`);
    if (ts.isBinaryExpression(node) && swaps[node.operatorToken.kind]) at('运算符', node.operatorToken, swaps[node.operatorToken.kind]!);
    if (ts.isExpressionStatement(node)) {
      const expression = ts.isVoidExpression(node.expression) ? node.expression.expression : node.expression;
      const call = ts.isAwaitExpression(expression) ? expression.expression : expression;
      // 日志不影响用户
      if (ts.isCallExpression(call) && !/^console\./.test(textOf(call))) at('调用', node, ';');
    }
    if (ts.isVariableDeclaration(node) && /^await modal\.confirm\(/.test(textOf(node.initializer ?? node))) at('确认框', node.initializer!, 'true');
    ts.forEachChild(node, visit);
  };
  visit(file);
  return mutants;
};

/** 对照用的改动序号：页面一打开就报错，任何真正打开页面的测试都必须失败。 */
export const CONTROL = -1;

const apply = (source: string, index: number) => {
  if (index === CONTROL) return `${source}\nthrow new Error('对照改动');\n`;
  const mutant = findMutants(source)[index];
  return source.slice(0, mutant.start) + mutant.text + source.slice(mutant.end);
};

/** 环境变量 PAGE_MUTANT 指定“文件路径#改动序号”，运行期间可以更换；没有设置时不做任何事。 */
export const pageMutants = (): Plugin | undefined => {
  if (process.env.PAGE_MUTANT === undefined) return undefined;
  const indexOf = (id: string) => {
    const [file, index] = process.env.PAGE_MUTANT!.split('#');
    return file && id.split('?')[0].endsWith(`/${file}`) ? Number(index) : undefined;
  };
  return {
    name: 'page-mutants',
    enforce: 'pre',
    // Vitest 会把转换结果缓存到磁盘；不区分缓存时，改坏的页面仍会使用原来的结果
    configureVitest: ({ defineCacheKeyGenerator }) =>
      defineCacheKeyGenerator(({ id }) => (indexOf(id) === undefined ? undefined : `mutant-${indexOf(id)}`)),
    transform(source, id) {
      const index = indexOf(id);
      return index === undefined || id.includes('?') ? undefined : apply(source, index);
    }
  };
};
