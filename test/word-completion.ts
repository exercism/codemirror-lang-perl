// The `‸` in each snippet of code marks the cursor.

import assert from 'assert';
import { EditorState } from '@codemirror/state';
import type { TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { ensureSyntaxTree } from '@codemirror/language';
import { CompletionContext } from '@codemirror/autocomplete';
import type { Completion, CompletionSource } from '@codemirror/autocomplete';
import { perl } from '../dist/index.js';

async function optionsAt(code: string) {
    const pos = code.indexOf('‸');
    const doc = code.slice(0, pos) + code.slice(pos + 1);
    const created = EditorState.create({ doc, selection: { anchor: pos }, extensions: [perl()] });
    // A busy machine can stop the first parse early, so finish it.
    ensureSyntaxTree(created, doc.length, 5000);
    const state = created.update({}).state;
    const found: { option: Completion; from: number }[] = [];
    for (const source of state.languageDataAt<CompletionSource>('autocomplete', pos)) {
        const result = await source(new CompletionContext(state, pos, false));
        if (result) for (const option of result.options) found.push({ option, from: result.from });
    }
    return { state, pos, found };
}

describe('completion of words and phrases', function () {
    it('a word is completed after another word and a space', async function () {
        const { state, pos, found } = await optionsAt('sub f {\n    return def‸\n}');
        const typed = found
            .filter(({ option }) => option.label == 'defined')
            .map(({ from }) => state.sliceDoc(from, pos));
        assert.deepEqual(typed, ['def']);
    });

    it('a snippet of several words is offered after its first word', async function () {
        const { found } = await optionsAt('use‸');
        assert.ok(found.some(({ option }) => option.label == 'use strict'));
    });

    it('a snippet of several words is still offered while its last word is typed', async function () {
        const { state, pos, found } = await optionsAt('use st‸');
        let changed = state;
        const match = found.find(
            ({ option, from }) =>
                (option.displayLabel ?? option.label) == 'use strict' &&
                option.label.startsWith(state.sliceDoc(from, pos))
        );
        assert.ok(match && typeof match.option.apply == 'function');
        const view = { state, dispatch: (spec: TransactionSpec) => (changed = state.update(spec).state) };
        match.option.apply(view as unknown as EditorView, match.option, match.from, pos);
        assert.ok(changed.doc.toString().startsWith('use strict'));
    });
});
