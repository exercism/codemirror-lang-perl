# CodeMirror 6 Perl language package

## Exercism's fork

This is Exercism's fork of [drgrice1/codemirror-lang-perl](https://github.com/drgrice1/codemirror-lang-perl), by Glenn Rice.
Exercism uses it in the Perl editor on [exercism.org](https://exercism.org).
It is published on npm as `@exercism/codemirror-lang-perl`.
Our changes are on the `exercism` branch, and the `main` branch follows upstream.
Below this section, the README is upstream's.

The fork adds:

- Autocomplete for keywords, builtin functions, snippets, and the variables, subs, packages and constants declared in the file.
  A `my` variable is offered after its declaration, inside the block that declares it.
  After a `$`, it also offers the elements of declared arrays and hashes, so a declared `@items` gives `$items`.
- Postfix dereference, such as `$list->@*`, `$hash->%*`, `$list->$#*` and the slices `$list->@[0, 1]` and `$hash->@{...}`.
- The class feature of Perl 5.38: `class`, `field`, `method` and `ADJUST`.
- `given`, `when` and `default` blocks.
- Smaller parsing improvements, such as `s"a"b"`, `y///c`, `grep /x/, @list` and `/^$word$/`.

As well as `perl()` and `perlLanguage`, the package exports:

- `perlCompletion`, which holds the two completion sources below as language data.
- `localCompletionSource`, which completes the names declared in the file.
- `keywordCompletionSource`, which completes keywords, builtin functions and snippets.
- `snippets`, which holds the snippets offered by `keywordCompletionSource`.

### Install and use

To install it, run:

```sh
npm install @exercism/codemirror-lang-perl
```

Then add `perl()` to the editor's extensions:

```js
import { EditorView, basicSetup } from 'codemirror';
import { perl } from '@exercism/codemirror-lang-perl';

new EditorView({
 doc: 'my $name = "World";\nprint "Hello, $name!\\n";\n',
 extensions: [basicSetup, perl()],
 parent: document.body
});
```

### Building and testing

Run `npm install` to install the dependencies and build the package into `dist/`.
Run `npm run build` to rebuild it, and `npm test` to run the tests.

### Contributing

Contributions to this fork follow the Exercism [Code of Conduct](https://exercism.org/docs/using/legal/code-of-conduct).
Please read about how to [contribute to Exercism](https://exercism.org/docs/building).

---

This package implements Perl language support for the [CodeMirror](https://codemirror.net/6/) code editor.

This code is released under an [MIT license](https://github.com/drgrice1/lang-perl/tree/main/LICENSE).

## API Reference

- perl() → [LanguageSupport](https://codemirror.net/docs/ref#language.LanguageSupport)
- perlLanguage: [LRLanguage](https://codemirror.net/docs/ref#language.LRLanguage)
