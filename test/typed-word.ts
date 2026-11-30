// The `‸` in each snippet of code marks the cursor.

import { strict as assert } from 'assert';
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { CompletionContext } from '@codemirror/autocomplete';
import type { CompletionSource } from '@codemirror/autocomplete';
import { perl } from '../dist/index.js';

// Whether any option's label holds `word` as a whole word.
async function offers(language: Extension, code: string, word: string) {
    const pos = code.indexOf('‸');
    const doc = code.slice(0, pos) + code.slice(pos + 1);
    const created = EditorState.create({ doc, extensions: [language] });
    // A busy machine can stop the first parse early, so finish it.
    ensureSyntaxTree(created, doc.length, 5000);
    const state = created.update({}).state;
    for (const source of state.languageDataAt<CompletionSource>('autocomplete', pos)) {
        const result = await source(new CompletionContext(state, pos, false));
        if (result?.options.some((option) => option.label.split(/\s+/).includes(word))) return true;
    }
    return false;
}

describe('the word being typed', function () {
    it('a word being typed is not offered as a name it declares', async function () {
        assert.equal(await offers(perl(), 'sub add {\n    my ($tot‸, $b) = @_;\n}', '$tot'), false);
    });

    it('a word being typed in unclosed code is not offered as a name it declares', async function () {
        assert.equal(await offers(perl(), 'sub add {\n    foreach my $tot‸', '$tot'), false);
    });

    it('a name declared elsewhere in the file is offered', async function () {
        assert.equal(await offers(perl(), 'my $total = 1;\nprint $tota‸;', '$total'), true);
        assert.equal(await offers(perl(), 'my $total = 1;\nprint $total‸;', '$total'), true);
    });
});
