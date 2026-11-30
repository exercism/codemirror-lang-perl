import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { snippetCompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { Text } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { IterMode, NodeWeakMap } from '@lezer/common';
import { namedUnaryOperators, listOperators } from './operators';
import { completeWords } from './complete-words';
import { onlyAtCursor } from './typed-word';

/// A collection of Perl snippets.
export const snippets: readonly Completion[] = [
    snippetCompletion('sub ${name} {\n\tmy (${args}) = @_;\n\t${}\n}', {
        label: 'sub',
        detail: 'definition',
        type: 'keyword'
    }),
    snippetCompletion('sub ${name} (${params}) {\n\t${}\n}', {
        label: 'sub',
        detail: 'definition with signature',
        type: 'keyword'
    }),
    snippetCompletion('if (${condition}) {\n\t${}\n}', { label: 'if', detail: 'block', type: 'keyword' }),
    snippetCompletion('if (${condition}) {\n\t${}\n}\nelse {\n\t${}\n}', {
        label: 'if',
        detail: '/ else block',
        type: 'keyword'
    }),
    snippetCompletion('unless (${condition}) {\n\t${}\n}', { label: 'unless', detail: 'block', type: 'keyword' }),
    snippetCompletion('for my ${$item} (${@list}) {\n\t${}\n}', {
        label: 'for',
        detail: 'each item',
        type: 'keyword'
    }),
    snippetCompletion('foreach my ${$item} (${@list}) {\n\t${}\n}', {
        label: 'foreach',
        detail: 'each item',
        type: 'keyword'
    }),
    snippetCompletion('for (my ${$i} = 0; ${$i} < ${n}; ${$i}++) {\n\t${}\n}', {
        label: 'for',
        detail: 'loop',
        type: 'keyword'
    }),
    snippetCompletion('while (${condition}) {\n\t${}\n}', { label: 'while', detail: 'loop', type: 'keyword' }),
    snippetCompletion('package ${Name};\n\nuse v5.38;\n\n${}\n\n1;', {
        label: 'package',
        detail: 'declaration',
        type: 'keyword'
    }),
    snippetCompletion('class ${Name} {\n\tfield ${$name} :param;\n\n\t${}\n}', {
        label: 'class',
        detail: 'definition',
        type: 'keyword'
    }),
    snippetCompletion('method ${name} (${params}) {\n\t${}\n}', {
        label: 'method',
        detail: 'definition',
        type: 'keyword'
    }),
    snippetCompletion('use strict;\nuse warnings;\n', { label: 'use strict', detail: 'and warnings', type: 'keyword' })
];

const keywords = [
    'if elsif else unless while until for foreach last next redo return goto do eval given when default continue',
    'my our local state sub package use no require class field method ADJUST BEGIN END',
    'and or not xor eq ne lt gt le ge cmp isa',
    '__PACKAGE__ __FILE__ __LINE__ __SUB__ __END__ __DATA__ STDIN STDOUT STDERR SUPER'
]
    .join(' ')
    .split(' ')
    .map((label): Completion => ({ label, type: 'keyword' }));

const builtins = [
    ...namedUnaryOperators,
    ...listOperators,
    ...'grep map join sort unpack print printf say push pop shift unshift splice keys values each bless'.split(' '),
    ...'wantarray exec system fork time wait'.split(' ')
]
    .filter((label, i, all) => all.indexOf(label) == i)
    .map((label): Completion => ({ label, type: 'function' }));

// Variables that every Perl program can use without declaring them.
const globalVariables = ['$_', '$0', '$1', '$a', '$b', '$!', '$@', '@_', '@ARGV', '%ENV'].map(
    (label): Completion => ({ label, type: 'variable' })
);

const keywordSource = completeWords([...snippets, ...keywords, ...builtins]);

// Nodes that start a new scope for the names declared inside them.
const scopeNodes = new Set([
    'Program',
    'Block',
    'FunctionDefinition',
    'MethodDefinition',
    'AnonymousFunction',
    'ForStatement1',
    'ForStatement2'
]);

// Nothing is completed inside these nodes.
const dontComplete = new Set([
    'Comment',
    'PodStatement',
    'EndDataStatement',
    'StringSingleQuoted',
    'StringDoubleQuoted',
    'StringQQuoted',
    'StringQqQuoted',
    'QWList',
    'BacktickQuoted',
    'CommandQxQuoted',
    'PatternMatch',
    'PatternMatchM',
    'RegexQr',
    'SubstitutionS',
    'TransliterationTrOrY',
    'HeredocInitializer',
    'InterpolatedHeredocBody',
    'UninterpolatedHeredocBody'
]);

const variableNodes = new Set(['ScalarVariable', 'ArrayVariable', 'HashVariable']);

interface Declaration {
    // The name with its sigil, as in `$count`, or the bare name of a sub or package.
    name: string;
    type: string;
    // A lexical variable can be used only after the place where it is declared.
    from: number;
}

const cache = new NodeWeakMap<Declaration[]>();

// `${count}` and `$count` are the same variable.
const variableName = (doc: Text, node: SyntaxNode) =>
    doc.sliceString(node.from, node.to).replace(/^([$@%])\{\s*(\w+)\s*\}$/, '$1$2');

const addVariables = (doc: Text, node: SyntaxNode, add: (decl: Declaration) => void) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
        if (variableNodes.has(child.name)) add({ name: variableName(doc, child), type: 'variable', from: child.from });
        else if (child.name == 'ParenthesizedArguments') addVariables(doc, child, add);
    }
};

const getScope = (doc: Text, scope: SyntaxNode): Declaration[] => {
    const cached = cache.get(scope);
    if (cached) return cached;

    const declarations: Declaration[] = [];
    const add = (decl: Declaration) => declarations.push(decl);

    // The loop variable of `for my $item (@list) { ... }` belongs to the loop.
    if (scope.name == 'ForStatement2') addVariables(doc, scope, add);

    let top = true;
    scope.cursor(IterMode.IncludeAnonymous).iterate((node) => {
        if (top) {
            top = false;
            return;
        }
        switch (node.name) {
            case 'FunctionDefinition':
            case 'MethodDefinition': {
                const name = node.node.getChild('FunctionName');
                if (name)
                    add({
                        name: doc.sliceString(name.from, name.to),
                        type: node.name == 'MethodDefinition' ? 'method' : 'function',
                        from: 0
                    });
                return false;
            }
            case 'VariableDeclaration': {
                const keyword = node.node.firstChild;
                if (keyword && keyword.name != 'local') addVariables(doc, node.node, add);
                return false;
            }
            case 'FieldDeclaration':
                addVariables(doc, node.node, add);
                return;
            case 'FunctionSignature':
                addVariables(doc, node.node, add);
                return false;
            case 'PackageStatement':
            case 'ClassStatement': {
                const name = node.node.getChild('PackageName');
                if (name) add({ name: doc.sliceString(name.from, name.to), type: 'namespace', from: 0 });
                return;
            }
            case 'UseConstantStatement': {
                const name = node.node.getChild('Constant');
                if (name) add({ name: doc.sliceString(name.from, name.to), type: 'constant', from: 0 });
                return false;
            }
        }
        if (scopeNodes.has(node.name)) return false;
    });

    cache.set(scope, declarations);
    return declarations;
};

const options = (declarations: Declaration[], sigil: string, pos: number): Completion[] => {
    const seen = new Set<string>();
    const result: Completion[] = [];
    const push = (label: string, type: string, detail?: string) => {
        if (seen.has(label)) return;
        seen.add(label);
        result.push(detail ? { label, type, detail } : { label, type });
    };

    for (const decl of declarations) {
        const declSigil = /^[$@%]/.test(decl.name) ? decl.name[0] : '';
        if (declSigil && decl.from > pos) continue;
        if (!sigil) {
            if (!declSigil) push(decl.name, decl.type);
        } else if (declSigil == sigil) {
            push(decl.name, decl.type);
        } else if (declSigil && sigil == '$') {
            // An element of `@list` is written `$list[0]`, and an element of `%hash` is `$hash{key}`.
            push('$' + decl.name.slice(1), decl.type, decl.name + ' element');
        } else if (declSigil == '%' && sigil == '@') {
            // A slice of `%hash` is written `@hash{...}`.
            push('@' + decl.name.slice(1), decl.type, decl.name + ' slice');
        }
    }
    if (sigil) for (const v of globalVariables) if (v.label.startsWith(sigil)) push(v.label, 'variable');
    return result;
};

const definitionNodes = new Set(['FunctionDefinition', 'MethodDefinition']);

const inNode = (node: SyntaxNode | null, names: Set<string>) => {
    for (; node; node = node.parent) if (names.has(node.name)) return true;
    return false;
};

/// A completion source for the variables, subs, packages and constants declared in a Perl file. A lexical
/// variable is offered only inside the block that declares it, and after its declaration.
export const localCompletionSource: CompletionSource = (context: CompletionContext): CompletionResult | null => {
    const tree = syntaxTree(context.state);
    const inner = tree.resolveInner(context.pos, -1);
    if (inNode(inner, dontComplete)) return null;
    if (inner.name == 'Identifier' && inner.parent?.name == 'FunctionName' && inNode(inner, definitionNodes))
        return null;

    const word = context.matchBefore(/[$@%]?\w*$/);
    if (!word || (word.from == word.to && !context.explicit)) return null;
    const sigil = /^[$@%]/.test(word.text) ? word.text[0] : '';

    let declarations: Declaration[] = [];
    for (let node: SyntaxNode | null = inner; node; node = node.parent)
        if (scopeNodes.has(node.name)) declarations = declarations.concat(getScope(context.state.doc, node));
    declarations = declarations.filter((decl) => !onlyAtCursor(context, decl.name));

    return { options: options(declarations, sigil, context.pos), from: word.from, validFor: /^[$@%]?\w*$/ };
};

/// A completion source for Perl keywords, builtin functions and snippets. It offers nothing after a sigil, or
/// inside strings and comments.
export const keywordCompletionSource: CompletionSource = (context: CompletionContext) => {
    const inner = syntaxTree(context.state).resolveInner(context.pos, -1);
    if (inNode(inner, dontComplete)) return null;
    const before = context.matchBefore(/[$@%&]?\w*$/);
    if (before && /^[$@%&]/.test(before.text)) return null;
    // A method name follows `->`.
    if (before && context.state.sliceDoc(before.from - 2, before.from) == '->') return null;
    return keywordSource(context);
};
