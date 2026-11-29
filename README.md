# CodeMirror 6 Perl language package

This package implements Perl language support for the [CodeMirror](https://codemirror.net/6/) code editor.

This code is released under an [MIT license](https://github.com/drgrice1/lang-perl/tree/main/LICENSE).

## Exercism's branch

This is Exercism's fork of [drgrice1/codemirror-lang-perl](https://github.com/drgrice1/codemirror-lang-perl), by Glenn Rice.
The `main` branch follows upstream.
Exercism's work is on the `exercism` branch, which is published as `@exercism/codemirror-lang-perl` and used by the editor on [exercism.org](https://exercism.org).

The `exercism` branch adds:

- Autocomplete for keywords, builtin functions, snippets, and the variables, subs, packages and constants declared in the file.
  A `my` variable is offered after its declaration, inside the block that declares it.
  After a `$`, the elements of declared arrays and hashes are offered too, so `@items` gives `$items`.
- Postfix dereference, such as `$list->@*`, `$hash->%*`, `$list->$#*` and the slices `$list->@[0, 1]` and `$hash->@{...}`.
- The class feature of Perl 5.38: `class`, `field`, `method` and `ADJUST`.
- `given`, `when` and `default` blocks.
- Smaller parsing improvements, such as `s"a"b"`, `y///c`, `grep /x/, @list` and `/^$word$/`.

## Install

```sh
npm install @exercism/codemirror-lang-perl
```

## Usage

```js
import { EditorView, basicSetup } from 'codemirror';
import { perl } from '@exercism/codemirror-lang-perl';

new EditorView({
 doc: 'my $name = "World";\nprint "Hello, $name!\\n";\n',
 extensions: [basicSetup, perl()],
 parent: document.body
});
```

## API Reference

- perl() → [LanguageSupport](https://codemirror.net/docs/ref#language.LanguageSupport)
- perlLanguage: [LRLanguage](https://codemirror.net/docs/ref#language.LRLanguage)
- perlCompletion: the two completion sources below, as language data
- localCompletionSource: completes names declared in the file
- keywordCompletionSource: completes keywords, builtin functions and snippets
- snippets: the snippets offered by keywordCompletionSource

## Development

Run `npm install` to install the dependencies and build the package into `dist/`.
Run `npm run build` to rebuild it, and `npm test` to run the tests.
