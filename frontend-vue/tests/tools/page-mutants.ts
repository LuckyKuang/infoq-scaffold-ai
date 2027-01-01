import { parse } from '@vue/compiler-sfc';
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

interface TemplateNode {
  type: number;
  tag?: string;
  props?: TemplateProp[];
  children?: TemplateNode[];
}
interface TemplateProp {
  type: number;
  name: string;
  rawName?: string;
  loc: { start: { offset: number }; end: { offset: number } };
  value?: { content: string; loc: { start: { offset: number }; end: { offset: number } } };
  exp?: { loc: { start: { offset: number }; end: { offset: number }; source: string } };
  arg?: { content: string };
}

const ELEMENT = 1;
const ATTRIBUTE = 6;
const DIRECTIVE = 7;

export const findMutants = (source: string): Mutant[] => {
  const mutants: Mutant[] = [];
  const add = (kind: string, start: number, end: number, text: string) =>
    mutants.push({
      kind,
      start,
      end,
      text,
      line: source.slice(0, start).split('\n').length,
      original: source.slice(start, end).replace(/\s+/g, ' ')
    });

  const visitTemplate = (node: TemplateNode) => {
    for (const prop of node.props ?? []) {
      const { start, end } = prop.loc;
      if (prop.type === ATTRIBUTE && node.tag === 'el-table-column' && prop.name === 'prop' && prop.value) {
        add('表格列', prop.value.loc.start.offset + 1, prop.value.loc.end.offset - 1, `${prop.value.content}X`);
      }
      if (prop.type !== DIRECTIVE || !prop.exp) continue;
      const exp = prop.exp.loc;
      if (/^has-?[Pp]ermi$|^has-?[Rr]oles$/.test(prop.name)) add('按钮权限', start.offset, end.offset, '');
      else if (prop.name === 'model' && /^[\w.]+\.\w+$/.test(exp.source)) add('绑定字段', exp.end.offset, exp.end.offset, 'X');
      else if (prop.name === 'if' || prop.name === 'show' || prop.name === 'else-if')
        add('显示条件', exp.start.offset, exp.end.offset, `!(${exp.source})`);
      else if (prop.name === 'on') add('操作事件', start.offset, end.offset, '');
      else if (prop.name === 'bind' && prop.arg?.content === 'disabled') add('禁用条件', start.offset, end.offset, '');
      else if (prop.name === 'bind' && prop.arg?.content === 'value' && /\.value$/.test(exp.source)) {
        add('选项取值', exp.start.offset, exp.end.offset, exp.source.replace(/\.value$/, '.label'));
      }
    }
    node.children?.forEach((child) => (child.type === ELEMENT || child.children ? visitTemplate(child) : undefined));
  };
  const { descriptor } = /<\/(template|script)>/.test(source) ? parse(source) : { descriptor: undefined };
  if (descriptor?.template?.ast) visitTemplate(descriptor.template.ast as unknown as TemplateNode);

  const block = descriptor?.scriptSetup ?? descriptor?.script;
  const script = descriptor ? block?.content : source;
  if (script) {
    const offset = block?.loc.start.offset ?? 0;
    const file = ts.createSourceFile('page.ts', script, ts.ScriptTarget.Latest, true);
    const at = (kind: string, node: ts.Node, text: string) => add(kind, offset + node.getStart(file), offset + node.getEnd(), text);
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
    const isRule = (node: ts.ObjectLiteralExpression) =>
      ts.isArrayLiteralExpression(node.parent) &&
      node.properties.some((item) => ['trigger', 'validator', 'pattern'].includes(item.name?.getText(file) ?? ''));
    const visitScript = (node: ts.Node) => {
      if (ts.isObjectLiteralExpression(node) && isRule(node)) {
        at('校验规则', node, '{}');
        return;
      }
      if (ts.isIfStatement(node)) at('判断条件', node.expression, `!(${node.expression.getText(file)})`);
      if (ts.isConditionalExpression(node)) at('判断条件', node.condition, `!(${node.condition.getText(file)})`);
      if (ts.isBinaryExpression(node) && swaps[node.operatorToken.kind]) at('运算符', node.operatorToken, swaps[node.operatorToken.kind]!);
      if (ts.isExpressionStatement(node)) {
        const call = ts.isAwaitExpression(node.expression) ? node.expression.expression : node.expression;
        // 日志不影响用户；defineEmits 只是编译时的声明
        if (ts.isCallExpression(call) && !/^(console\.|defineEmits\b)/.test(call.getText(file)))
          at(/\$modal\.confirm/.test(call.getText(file)) ? '确认框' : '调用', node, ';');
      }
      if (ts.isPropertyAssignment(node) && /^form\.value\.\w+$/.test(node.initializer.getText(file))) at('提交字段', node.initializer, 'undefined');
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(node.right.kind)
      ) {
        at('开关取值', node.right, node.right.kind === ts.SyntaxKind.TrueKeyword ? 'false' : 'true');
      }
      ts.forEachChild(node, visitScript);
    };
    visitScript(file);
  }
  return mutants;
};

/** 对照用的改动序号：页面一打开就报错，任何真正打开页面的测试都必须失败。 */
export const CONTROL = -1;

const apply = (source: string, index: number) => {
  if (index === CONTROL) {
    const error = "\nthrow new Error('对照改动');\n";
    return source.includes('<script') ? source.replace(/<script setup[^>]*>/, `$&${error}`) : source + error;
  }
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
