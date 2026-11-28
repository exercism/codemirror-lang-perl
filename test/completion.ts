import { strict as assert } from 'assert';
import { CompletionContext } from '@codemirror/autocomplete';
import type { CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { perl, localCompletionSource, keywordCompletionSource } from '../dist/index.js';

// `|` marks the cursor.
const stateAt = (doc: string) => {
    const pos = doc.indexOf('|');
    const text = doc.slice(0, pos) + doc.slice(pos + 1);
    let state = EditorState.create({ doc: text, extensions: [perl()] });
    // EditorState.create parses only for a short time, so finish the parse before looking at the tree.
    ensureSyntaxTree(state, text.length, 5000);
    state = state.update({}).state;
    return { state, pos };
};

const labels = (source: CompletionSource, doc: string, explicit = false) => {
    const { state, pos } = stateAt(doc);
    const result = source(new CompletionContext(state, pos, explicit)) as CompletionResult | null;
    return result ? result.options.map((o) => o.label) : null;
};

const local = (doc: string, explicit = false) => labels(localCompletionSource, doc, explicit);
const keywords = (doc: string, explicit = false) => labels(keywordCompletionSource, doc, explicit);

describe('completion', function () {
    it('offers scalars declared earlier in the file', function () {
        const options = local('my $count = 1;\nmy $total = 2;\nprint $|');
        assert.ok(options?.includes('$count'));
        assert.ok(options?.includes('$total'));
    });

    it('offers arrays and hashes by their sigil', function () {
        const doc = 'my @items = (1);\nmy %seen;\n';
        assert.ok(local(doc + 'push @|')?.includes('@items'));
        assert.ok(!local(doc + 'push @|')?.includes('%seen'));
        assert.ok(local(doc + 'keys %|')?.includes('%seen'));
    });

    it('offers an element of an array or hash after a $', function () {
        const options = local('my @items = (1);\nmy %seen;\nprint $|');
        assert.ok(options?.includes('$items'));
        assert.ok(options?.includes('$seen'));
    });

    it('does not offer a variable before its declaration', function () {
        const options = local('print $|;\nmy $later = 1;');
        assert.ok(!options?.includes('$later'));
    });

    it('offers a variable only inside the block that declares it', function () {
        const doc = 'sub f {\n    my $inner = 1;\n    $|\n}\nsub g {\n    $\n}';
        assert.ok(local(doc)?.includes('$inner'));
        const outside = 'sub f {\n    my $inner = 1;\n}\nsub g {\n    $|\n}';
        assert.ok(!local(outside)?.includes('$inner'));
    });

    it('offers signature parameters inside the sub', function () {
        const options = local('sub add ($left, $right) {\n    return $|\n}');
        assert.ok(options?.includes('$left'));
        assert.ok(options?.includes('$right'));
        assert.ok(!local('sub add ($left) { 1 }\n$|')?.includes('$left'));
    });

    it('offers the loop variable inside the loop', function () {
        assert.ok(local('for my $item (@list) {\n    say $|\n}')?.includes('$item'));
        assert.ok(!local('for my $item (@list) { }\nsay $|')?.includes('$item'));
    });

    it('offers fields inside a class', function () {
        const options = local('class Counter;\nfield $count :param;\nmethod inc { $| }');
        assert.ok(options?.includes('$count'));
    });

    it('offers subs, methods, packages and constants by name', function () {
        const doc =
            'package Bob;\nuse constant LIMIT => 10;\nsub hey ($msg) { 1 }\nclass Pt;\nmethod norm { 1 }\nsub main {\n    h|\n}';
        const options = local(doc);
        assert.ok(options?.includes('hey'));
        assert.ok(options?.includes('norm'));
        assert.ok(options?.includes('Bob'));
        assert.ok(options?.includes('LIMIT'));
        assert.ok(!options?.includes('$msg'));
    });

    it('offers subs defined later in the file', function () {
        assert.ok(local('my $x = sha|;\nsub shape { 1 }')?.includes('shape'));
    });

    it('offers nothing in strings or comments', function () {
        assert.equal(local("my $x = 1;\nmy $s = '$|';"), null);
        assert.equal(local('my $x = 1;\n# $|'), null);
        assert.equal(keywords("my $s = 'pri|';"), null);
        assert.equal(keywords('# pri|'), null);
    });

    it('offers keywords, builtins and snippets', function () {
        const options = keywords('pri|');
        assert.ok(options?.includes('print'));
        assert.ok(options?.includes('foreach'));
        assert.ok(options?.includes('length'));
        assert.ok(options?.includes('use strict'));
        const { state, pos } = stateAt('su|');
        const result = keywordCompletionSource(new CompletionContext(state, pos, false)) as CompletionResult;
        assert.ok(result.options.some((o) => o.label == 'sub' && o.detail == 'definition with signature'));
    });

    it('offers no keywords after a sigil or an arrow', function () {
        assert.equal(keywords('my $x = 1; $pr|'), null);
        assert.equal(keywords('$obj->pr|'), null);
    });
});
