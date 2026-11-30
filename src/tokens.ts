import type { InputStream } from '@lezer/lr';
import { ContextTracker, ExternalTokenizer } from '@lezer/lr';
import { namedUnaryOperators, listOperators } from './operators';
import {
    automaticSemicolon,
    statementEnd,
    UnrestrictedIdentifier,
    FileTestOp,
    IOOperatorStart,
    Glob,
    ReadonlySTDIN,
    IOOperatorEnd,
    SpecialScalarVariable,
    NamedUnaryOperator,
    ListOperator,
    HeredocStartIdentifier,
    uninterpolatedHeredocStart,
    interpolatedHeredocStart,
    HeredocEndIdentifier,
    InterpolatedStringContent,
    EscapeSequence,
    afterInterpolation,
    packageNamePart,
    afterPackageName,
    QuoteLikeStartDelimiter,
    QuoteLikeSeparatorDelimiter,
    QuoteLikeEndDelimiter,
    StringContent,
    QWElement,
    patternMatchStart,
    repetitionOperator,
    RegexOptions,
    regexEnd,
    PodDirective,
    PodContent,
    PodCut,
    endDataBlock,
    Float,
    m,
    q,
    qq,
    qr,
    qw,
    qx,
    s,
    tr,
    y,
    Prototype,
    bareHashKey,
    unnamedParameterMark,
    attributeArgumentsStart,
    PackageName,
    Version
} from './perl.grammar.terms.js';

const isUpperCaseASCIILetter = (ch: number) => ch >= 65 && ch <= 90;
const isLowerCaseASCIILetter = (ch: number) => ch >= 97 && ch <= 122;
const isASCIILetter = (ch: number) => isLowerCaseASCIILetter(ch) || isUpperCaseASCIILetter(ch);
const isDigit = (ch: number) => ch >= 48 && ch <= 57;

const isIdentifierChar = (ch: number) => ch == 95 /* _ */ || isASCIILetter(ch) || isDigit(ch);
const isVariableStartChar = (ch: number) => ch == 95 /* _ */ || isASCIILetter(ch);

const isRegexOptionChar = (ch: number, regexType: number) => {
    if (regexType === tr || regexType === y) {
        if (ch == 99 /* c */ || ch == 100 /* d */ || ch == 115 /* s */ || ch == 114 /* r */) return true;
        return false;
    }

    if (
        ch == 109 /* m */ ||
        ch == 115 /* s */ ||
        ch == 105 /* i */ ||
        ch == 120 /* x */ ||
        ch == 112 /* p */ ||
        ch == 111 /* o */ ||
        ch == 100 /* d */ ||
        ch == 117 /* u */ ||
        ch == 97 /* a */ ||
        ch == 108 /* l */ ||
        ch == 110 /* n */
    )
        return true;

    if ((regexType === m || regexType === s) && (ch == 103 /* g */ || ch == 99) /* c */) return true;
    if (regexType == s && (ch == 101 /* e */ || ch == 114) /* r */) return true;

    return false;
};

// !"$%&'()*+,-./0123456789:;<=>?@[\]`|~
// For arrays this is only used for interpolation and in that case only @$, @+, @-, and @1 .. @9 are allowed.
export const isSpecialVariableChar = (ch: number, arrayType = false) =>
    arrayType
        ? ch == 36 || ch == 43 || ch == 45 || (ch >= 49 && ch <= 57)
        : (ch >= 33 && ch != 35 && ch <= 64) || ch == 91 || ch == 92 || ch == 93 || ch == 96 || ch == 124 || ch == 126;

/* 0-9, a-f, A-F */
const isHex = (ch: number) => isDigit(ch) || (ch >= 97 && ch <= 102) || (ch >= 65 && ch <= 70);

// ' ', \t, \n, \r
const isWhitespace = (ch: number) => ch == 32 || ch == 9 || ch == 10 || ch == 13;

const gobbleWhitespace = (input: InputStream) => {
    while (isWhitespace(input.next)) input.advance();
};

// rwxoRWXOezsfdlpSbctugkTBMAC
const isFileTestOperatorChar = (ch: number) =>
    ch == 114 ||
    ch == 119 ||
    ch == 120 ||
    ch == 111 ||
    ch == 82 ||
    ch == 87 ||
    ch == 88 ||
    ch == 79 ||
    ch == 101 ||
    ch == 122 ||
    ch == 115 ||
    ch == 102 ||
    ch == 100 ||
    ch == 108 ||
    ch == 112 ||
    ch == 83 ||
    ch == 98 ||
    ch == 99 ||
    ch == 116 ||
    ch == 117 ||
    ch == 103 ||
    ch == 107 ||
    ch == 84 ||
    ch == 66 ||
    ch == 77 ||
    ch == 65 ||
    ch == 67;

type ContextType = 'root' | 'quote' | 'quoteLike' | 'regex' | 'quoteLike&regex' | 'heredoc' | 'iooperator';

const heredocQueue: Context[] = [];

// Base class that all tracker contexts extend.
class Context {
    type: ContextType;
    parent: Context | null;
    stackPos: number;

    // Used by quote and quoteLike operators.
    startDelimiter?: number;
    endDelimiter?: number;

    // Used by quoteLike operators.
    quoteLikeType?: number;
    nestLevel = 0;

    // Used by heredocs.
    tag?: number[];
    indented = false;
    inBody = false;
    newlinePos?: number;

    // Used by any interpolating context.
    interpolating = false;

    constructor(
        type: ContextType,
        parent: Context | null = null,
        stackPos = -1,
        options: {
            startDelimiter?: number;
            quoteLikeType?: number;
            tag?: number[];
            interpolating?: boolean;
            indented?: boolean;
            newlinePos?: number;
        } = {}
    ) {
        this.type = type;
        this.parent = parent;
        this.stackPos = stackPos;
        this.quoteLikeType = options.quoteLikeType;
        this.interpolating = options.interpolating ?? true;
        this.indented = options.indented ?? false;
        if (options.tag) this.tag = options.tag;
        if (typeof options.startDelimiter === 'number') this.setStartAndEndDelimiters(options.startDelimiter);
        if (typeof options.newlinePos === 'number') this.newlinePos = options.newlinePos;
    }

    setStartAndEndDelimiters(start: number) {
        this.startDelimiter = start;
        if (start == 40 /* ( */) {
            this.endDelimiter = 41 /* ) */;
        } else if (start == 60 /* < */) {
            this.endDelimiter = 62 /* > */;
        } else if (start == 91 /* [ */) {
            this.endDelimiter = 93 /* ] */;
        } else if (start == 123 /* { */) {
            this.endDelimiter = 125 /* } */;
        } else this.endDelimiter = start;
    }

    atEnd(input: InputStream) {
        if (this.type === 'heredoc') {
            if (!this.tag || input.peek(-1) !== 10) return false;
            let pos = 0;
            if (this.indented) {
                let nextChar = input.peek(pos);
                while (isWhitespace(nextChar)) nextChar = input.peek(++pos);
            }
            for (const tagCh of this.tag) {
                if (input.peek(pos++) !== tagCh) return false;
            }
            if (input.peek(pos) < 0 || input.peek(pos) == 10) return pos;
            return false;
        } else {
            return input.next === this.endDelimiter ? 1 : false;
        }
    }
}

export const contextTracker = new ContextTracker<Context>({
    start: new Context('root'),
    shift(context, term, stack, input) {
        if (term === q || term === qq || term === qx || term === qw) {
            return new Context('quoteLike', context, stack.pos, { quoteLikeType: term });
        } else if (term === m || term === qr || term === s || term === tr || term === y) {
            return new Context('quoteLike&regex', context, stack.pos, { quoteLikeType: term });
        } else if (term === IOOperatorStart) {
            return new Context('iooperator', context);
        } else if (term === HeredocStartIdentifier) {
            let pos = 0;
            const indented = input.next == 126; /* ~ */
            if (indented) ++pos;
            let haveWhitespace = false;
            while (isWhitespace(input.peek(pos))) {
                haveWhitespace = true;
                ++pos;
            }
            const quote =
                input.peek(pos) == 39 /* ' */ || input.peek(pos) == 34 /* " */ || input.peek(pos) == 96 /* ` */
                    ? input.peek(pos)
                    : undefined;
            if (!quote && haveWhitespace) return context;
            if (quote) ++pos;
            const backslashedTag = !quote && input.peek(pos) == 92; /* \\ */
            if (backslashedTag && (haveWhitespace || isWhitespace(input.peek(++pos)))) return context;
            if (!isIdentifierChar(input.peek(pos))) return context;
            const tag = [input.peek(pos++)];
            for (;;) {
                const next = input.peek(pos++);
                if (!isIdentifierChar(next)) break;
                tag.push(next);
            }
            if (heredocQueue[0]?.stackPos !== stack.pos) {
                while (input.peek(pos) != 10 /* \n */ && input.peek(pos) >= 0) ++pos;
                heredocQueue.unshift(
                    new Context('heredoc', context, stack.pos, {
                        tag,
                        interpolating: (!quote || quote == 34 || quote == 96) && !backslashedTag,
                        indented,
                        newlinePos: input.pos + pos
                    })
                );
            }
            return context;
        } else if (term === patternMatchStart) {
            if (input.next == 47 /* / */)
                return new Context('regex', context, stack.pos, { startDelimiter: 47, quoteLikeType: m });
        } else if (
            (context.type !== 'quote' || input.next != context.endDelimiter) &&
            term !== InterpolatedStringContent &&
            // In `s"a"b"` the quotes are the operator's delimiters, and they do not start a string.
            term !== QuoteLikeStartDelimiter &&
            term !== QuoteLikeSeparatorDelimiter &&
            term !== QuoteLikeEndDelimiter &&
            term !== StringContent
        ) {
            if (input.next == 34 /* " */ || input.next == 96 /* ` */) {
                return new Context('quote', context, stack.pos, { startDelimiter: input.next });
            }
        }

        if (context.type.startsWith('quoteLike') && term === QuoteLikeStartDelimiter) {
            let pos = 1;
            let startDelimiter = input.next;
            while (isWhitespace(startDelimiter)) startDelimiter = input.peek(pos++);
            if (startDelimiter >= 0) {
                context.setStartAndEndDelimiters(startDelimiter);
                // Note that q and qw are not interpolated, but don't need to set this because they can't accept
                // interpolated content.
                if (
                    context.quoteLikeType === tr ||
                    context.quoteLikeType === y ||
                    ((context.quoteLikeType === m ||
                        context.quoteLikeType === qr ||
                        context.quoteLikeType === qx ||
                        context.quoteLikeType === s) &&
                        startDelimiter == 39) /* ' */
                )
                    context.interpolating = false;
                return context;
            }
        }

        if (
            (term === interpolatedHeredocStart || term === uninterpolatedHeredocStart) &&
            heredocQueue.slice(-1)[0]?.newlinePos !== context.newlinePos
        ) {
            const heredocContext = heredocQueue.pop();
            if (heredocContext) {
                heredocContext.parent = context;
                heredocContext.inBody = true;
                return heredocContext;
            }
        }

        if (
            context.parent &&
            ((context.type === 'quote' && input.next === context.endDelimiter) ||
                (context.type === 'quoteLike' && term === QuoteLikeEndDelimiter) ||
                (context.type === 'regex' && term === regexEnd) ||
                (context.type === 'quoteLike&regex' && term === regexEnd) ||
                (context.type === 'heredoc' && term === HeredocEndIdentifier) ||
                (context.type === 'iooperator' && term === IOOperatorEnd))
        ) {
            return context.parent;
        }

        return context;
    },
    strict: false
});

export const semicolon = new ExternalTokenizer((input, stack) => {
    if (
        stack.canShift(statementEnd) &&
        !heredocQueue.length &&
        (input.peek(-1) == 59 /* ; */ ||
            (input.peek(-1) != 59 /* ; */ && (input.next < 0 || input.next == 10))) /* \n */
    ) {
        input.acceptToken(statementEnd, 0);
    } else if (
        stack.canShift(automaticSemicolon) &&
        input.next != 59 /* ; */ &&
        (input.next < 0 || input.next == 125) /* } */
    )
        input.acceptToken(automaticSemicolon);
});

// A bareword that is the entire key in a hash subscript is a string.  This is identified
// here so that the word is not tokenized as a builtin operator or keyword.
export const hashKey = new ExternalTokenizer((input, stack) => {
    if (!stack.canShift(bareHashKey) || !isVariableStartChar(input.next)) return;
    let pos = 1;
    while (isIdentifierChar(input.peek(pos))) ++pos;
    const end = pos;
    while (isWhitespace(input.peek(pos))) ++pos;
    if (input.peek(pos) == 125 /* } */) input.acceptToken(bareHashKey, end);
});

export const unrestrictedIdentifier = new ExternalTokenizer((input, stack) => {
    if (stack.canShift(UnrestrictedIdentifier)) {
        gobbleWhitespace(input);
        if (input.next < 0 || isASCIILetter(input.next) || input.next == 95 /* _ */) return;
        while (input.next >= 0 && isIdentifierChar(input.next)) input.advance();
        input.acceptToken(UnrestrictedIdentifier);
    }
});

export const signature = new ExternalTokenizer((input, stack) => {
    if (stack.canShift(attributeArgumentsStart) && input.next == 40 /* ( */ && isIdentifierChar(input.peek(-1))) {
        input.acceptToken(attributeArgumentsStart, 0);
        return;
    }

    if (
        stack.canShift(unnamedParameterMark) &&
        (input.next == 36 /* $ */ || input.next == 64 /* @ */ || input.next == 37) /* % */
    ) {
        // This will consider the `($)` in something like `sub f ($)` which could be either a signature or a
        // prototype to be a signature. Prototypes are bad practice. Don't use them.
        let pos = 1;
        while (isWhitespace(input.peek(pos))) ++pos;
        const next = input.peek(pos);
        if (
            next == 44 /* , */ ||
            next == 41 /* ) */ ||
            (input.next == 36 /* $ */ &&
                (next == 61 /* = */ ||
                    (next == 47 /* / */ && input.peek(pos + 1) == 47 /* / */ && input.peek(pos + 2) == 61) /* = */ ||
                    (next == 124 /* | */ && input.peek(pos + 1) == 124 /* | */ && input.peek(pos + 2) == 61))) /* = */
        )
            input.acceptToken(unnamedParameterMark, 1);
    }
});

// Note that is only to pick up special variables that won't be considered as a ScalarVariable already.
export const specialScalarVariable = new ExternalTokenizer((input, stack) => {
    if (stack.canShift(SpecialScalarVariable) && input.next == 36 /* $ */) {
        if (stack.canShift(Prototype)) return;
        const first = input.peek(1);
        const second = input.peek(2);
        if (first == 123 /* { */ && isSpecialVariableChar(second) && input.peek(3) == 125 /* } */) {
            input.acceptToken(SpecialScalarVariable, 4);
            return;
        }
        if (first == 123 /* { */ && second == 94 /* ^ */) {
            let pos = 3,
                ch;
            while ((isUpperCaseASCIILetter((ch = input.peek(pos))) || ch == 95) /* _ */ && ch != 125 /* } */) ++pos;
            if (ch == 125) {
                input.acceptToken(SpecialScalarVariable, pos + 1);
                return;
            }
        }
        if (first == 94 /* ^ */ && (isUpperCaseASCIILetter(second) || second == 95) /* _ */) {
            input.acceptToken(SpecialScalarVariable, 3);
            return;
        }
        if (!isSpecialVariableChar(first)) return;
        if (first == 36 /* $ */ && isIdentifierChar(second)) return;

        // In `/^$word$/` the last `$` is an anchor, and `$/` would run past the closing delimiter.
        const context: unknown = stack.context;
        if (
            context instanceof Context &&
            context.interpolating &&
            context.type !== 'root' &&
            context.nestLevel == 0 &&
            first === context.endDelimiter
        )
            return;

        // `$::` is the main package sigil, not the `$:` special variable followed by a bare `:`.
        if (first == 58 /* : */ && second == 58 /* : */) {
            input.acceptToken(SpecialScalarVariable, 3);
            return;
        }

        input.acceptToken(SpecialScalarVariable, 2);
        return;
    }
});

// Finds the longest lower case word coming up in the stream.  Returns an array
// containing the word and the ascii character code of the next character after it.
const peekLCWord = (input: InputStream): [string, number] => {
    let pos = 0;
    let word = '',
        nextChar: number;
    while (isLowerCaseASCIILetter((nextChar = input.peek(pos)))) {
        ++pos;
        word += String.fromCharCode(nextChar);
    }
    return [word, nextChar];
};

const fatCommaAhead = (input: InputStream, startPos = 0) => {
    let offset = startPos;
    while (isWhitespace(input.peek(offset))) ++offset;
    if (input.peek(offset) === 61 /* = */ && input.peek(offset + 1) === 62 /* > */) {
        return true;
    }
    return false;
};

export const builtinOperator = new ExternalTokenizer((input, stack) => {
    if (stack.canShift(NamedUnaryOperator)) {
        const [word, nextChar] = peekLCWord(input);
        if (namedUnaryOperators.includes(word) && !isIdentifierChar(nextChar) && !fatCommaAhead(input, word.length))
            input.acceptToken(NamedUnaryOperator, word.length);
    }

    if (stack.canShift(ListOperator)) {
        const [word, nextChar] = peekLCWord(input);
        if (listOperators.includes(word) && !isIdentifierChar(nextChar) && !fatCommaAhead(input, word.length))
            input.acceptToken(ListOperator, word.length);
    }
});

export const fileIO = new ExternalTokenizer(
    (input, stack) => {
        if (stack.canShift(FileTestOp) && !stack.canShift(PackageName)) {
            gobbleWhitespace(input);
            if (input.next == 45 /* - */ && isFileTestOperatorChar(input.peek(1)) && !isASCIILetter(input.peek(2)))
                input.acceptToken(FileTestOp, 2);
        }

        // Start an IO operator if the following input contains a '<' character that is not followed by another
        // one or the following input specifically contains <<>>.
        if (
            stack.canShift(IOOperatorStart) &&
            input.next == 60 &&
            (input.peek(1) != 60 || (input.peek(2) == 62 && input.peek(3) == 62))
        ) {
            input.acceptToken(IOOperatorStart, 1);
            return;
        }

        if (!(stack.context instanceof Context) || stack.context.type !== 'iooperator') return;

        // End the IO operator when the '>' character is encountered.
        if (stack.canShift(IOOperatorEnd) && input.next == 62) {
            input.acceptToken(IOOperatorEnd, 1);
            return;
        }

        // In this case the initial '<' started the IO operator, and what follows is '<>>'
        // to finish the read only standard input declaration.
        if (input.peek(0) == 60 && input.peek(1) == 62 && input.peek(2) == 62) {
            input.acceptToken(ReadonlySTDIN, 2);
            return;
        }

        let pos = 0,
            ch: number;
        const isPossibleVariable = input.next == 36; /* $ */
        if (isPossibleVariable) ++pos;
        let haveWhitespace = false,
            haveNonASCII = false;
        while ((ch = input.peek(pos)) >= 0 && ch != 62 /* > */) {
            if (isWhitespace(ch)) haveWhitespace = true;
            if (!isASCIILetter(ch)) haveNonASCII = true;
            ++pos;
        }
        if (
            (isPossibleVariable && !haveWhitespace && !haveNonASCII) ||
            (!isPossibleVariable && !haveWhitespace && !haveNonASCII) ||
            ch < 0
        )
            return;

        input.acceptToken(Glob, pos);
    },
    { contextual: true }
);

export const heredoc = new ExternalTokenizer(
    (input, stack) => {
        if (stack.canShift(HeredocStartIdentifier)) {
            const indented = input.next == 126; /* ~ */
            if (indented) input.advance();
            gobbleWhitespace(input);
            const quote =
                input.next == 39 /* ' */ || input.next == 34 /* " */ || input.next == 96 /* ` */
                    ? input.next
                    : undefined;
            if (!quote && isWhitespace(input.peek(-1))) return;
            if (quote) input.advance();
            if (input.next == 92 /* \\ */ && (isWhitespace(input.peek(-1)) || isWhitespace(input.advance()))) return;
            if (!isIdentifierChar(input.next)) return;
            for (;;) {
                input.advance();
                if (!isIdentifierChar(input.next)) break;
            }
            if (quote) {
                if (input.next != quote) return;
                input.advance();
            }
            input.acceptToken(HeredocStartIdentifier);
            return;
        }

        if (!(stack.context instanceof Context)) return;

        if (
            input.next == 10 /* \n */ &&
            heredocQueue.length &&
            heredocQueue.slice(-1)[0]?.newlinePos !== stack.context.newlinePos &&
            (stack.canShift(uninterpolatedHeredocStart) || stack.canShift(interpolatedHeredocStart))
        ) {
            if (heredocQueue.slice(-1)[0]?.interpolating) input.acceptToken(interpolatedHeredocStart, 1);
            else input.acceptToken(uninterpolatedHeredocStart, 1);
            return;
        }

        if (stack.context.type !== 'heredoc' || !stack.context.inBody) return;

        if (stack.context.interpolating) {
            const endCount = stack.context.atEnd(input);
            if (endCount) {
                input.acceptToken(HeredocEndIdentifier, endCount);
                return;
            } else if (input.next < 0) {
                input.acceptToken(HeredocEndIdentifier);
                return;
            }
        } else {
            const endCount = stack.context.atEnd(input);
            if (endCount) {
                input.acceptToken(HeredocEndIdentifier, endCount);
                return;
            }

            for (;;) {
                if (input.next < 0) {
                    input.acceptToken(HeredocEndIdentifier);
                    return;
                }
                if (input.next != 10 /* \n */) {
                    input.advance();
                    continue;
                }
                input.advance();
                const endCount = stack.context.atEnd(input);
                if (endCount) {
                    input.acceptToken(StringContent);
                    return;
                }
                input.advance();
            }
        }
    },
    { contextual: true }
);

const scanEscape = (input: InputStream) => {
    const after = input.peek(1);

    // A backslash at the end of the file has no character to escape yet.
    if (after < 0) return 1;

    // Restricted range octal character
    if (after >= 48 && after <= 55 /* 0-7 */) {
        let size = 2,
            next;
        while (size < 5 && (next = input.peek(size)) >= 48 && next <= 55) ++size;
        return size;
    }

    // Restricted range hexadecimal character
    if (after == 120 /* x */ && isHex(input.peek(2))) return isHex(input.peek(3)) ? 4 : 3;

    // Hexadecimal character
    if (after == 120 /* x */ && input.peek(2) == 123 /* { */) {
        // FIXME: There could be optional blanks at the beginning and end inside the braces.
        for (let size = 3; ; ++size) {
            const next = input.peek(size);
            if (next == 125 /* } */) return size + 1;
            if (!isHex(next)) break;
        }
    }

    // This could be any named unicode character or character sequence.
    if (after == 78 /* N */ && input.peek(2) == 123 /* { */) {
        for (let size = 3; ; ++size) {
            const next = input.peek(size);
            if (next == 125 /* } */) return size + 1;
            if (next < 0) break;
        }
    }

    // Octal character
    if (after == 111 /* o */ && input.peek(2) == 123 /* { */) {
        for (let size = 3; ; ++size) {
            const next = input.peek(size);
            if (next == 125 /* } */) return size + 1;
            if (next < 48 || next > 55 /* not 0-7 */) break;
        }
    }

    return 2;
};

export const interpolated = new ExternalTokenizer(
    (input, stack) => {
        if (!(stack.context instanceof Context) || !stack.context.interpolating) return;

        let content = false;
        for (; ; content = true) {
            if (
                heredocQueue.length &&
                (stack.context.type !== 'heredoc' ||
                    heredocQueue.slice(-1)[0]?.newlinePos !== stack.context.newlinePos) &&
                input.next == 10 /* \n */
            ) {
                break;
            }

            if (
                (stack.context.nestLevel == 0 && stack.context.atEnd(input)) ||
                input.next < 0 ||
                ((input.next == 36 /* $ */ || input.next == 64) /* @ */ &&
                    (isVariableStartChar(input.peek(1)) ||
                        input.peek(1) == 123 /* { */ ||
                        (isSpecialVariableChar(input.peek(1), input.next == 64 /* @ */) &&
                            (stack.context.nestLevel > 0 || input.peek(1) !== stack.context.endDelimiter))))
            ) {
                break;
            }

            if (
                stack.context.type.startsWith('quoteLike') &&
                stack.context.startDelimiter !== stack.context.endDelimiter &&
                input.next === stack.context.startDelimiter
            ) {
                ++stack.context.nestLevel;
            } else if (stack.context.nestLevel > 0 && input.next === stack.context.endDelimiter) {
                --stack.context.nestLevel;
            } else if (input.next == 92 /* \\ */) {
                const escaped = scanEscape(input);
                if (escaped) {
                    if (content) break;
                    else {
                        input.acceptToken(EscapeSequence, escaped);
                        return;
                    }
                }
            } else if (
                !content &&
                (input.next == 91 /* [ */ ||
                    input.next == 123 /* { */ ||
                    (input.next == 45 /* - */ &&
                        input.peek(1) == 62 /* > */ &&
                        (input.peek(2) == 91 /* [ */ || input.peek(2) == 123))) /* { */ &&
                stack.canShift(afterInterpolation)
            ) {
                input.acceptToken(afterInterpolation);
                return;
            } else if (
                !content &&
                input.next == 58 /* : */ &&
                input.peek(1) == 58 &&
                (stack.canShift(packageNamePart) || stack.canShift(afterPackageName))
            ) {
                let pos = 2,
                    ch;
                while (isIdentifierChar((ch = input.peek(pos)))) ++pos;
                if (ch == 58 && input.peek(pos + 1) == 58) input.acceptToken(packageNamePart);
                else input.acceptToken(afterPackageName);
                return;
            }
            input.advance();
        }
        if (content) input.acceptToken(InterpolatedStringContent);
    },
    { contextual: true }
);

// Note that the paired delimiters enabled by the extra_paired_delimiters
// feature are not dealt with by the quote-like tokenizers.
export const quoteLikeOperator = new ExternalTokenizer(
    (input, stack) => {
        if (!(stack.context instanceof Context) || !stack.context.type.startsWith('quoteLike')) return;

        if (!stack.context.startDelimiter) {
            const haveWhitespace = isWhitespace(input.next);
            let pos = 1;
            let nextChar = input.next;
            while (isWhitespace(nextChar)) nextChar = input.peek(pos++);

            if (
                stack.canShift(QuoteLikeStartDelimiter) &&
                nextChar >= 0 &&
                (!haveWhitespace || nextChar !== 35) &&
                (nextChar !== 61 || input.peek(pos) !== 62) // Do not accept "=" if followed by ">" (i.e., a fat comma).
            ) {
                input.acceptToken(QuoteLikeStartDelimiter, pos);
                return;
            }

            return;
        }

        if (stack.canShift(QWElement) && isWhitespace(input.next)) gobbleWhitespace(input);

        if (
            stack.canShift(QuoteLikeSeparatorDelimiter) &&
            stack.context.startDelimiter === stack.context.endDelimiter &&
            input.next === stack.context.endDelimiter
        ) {
            input.acceptToken(QuoteLikeSeparatorDelimiter, 1);
            return;
        } else if (
            stack.canShift(QuoteLikeEndDelimiter) &&
            stack.context.type === 'quoteLike&regex' &&
            stack.context.startDelimiter !== stack.context.endDelimiter &&
            input.next === stack.context.endDelimiter
        ) {
            input.acceptToken(QuoteLikeEndDelimiter, 1);
            return;
        }

        if (
            stack.canShift(QuoteLikeStartDelimiter) &&
            stack.context.type === 'quoteLike&regex' &&
            stack.context.startDelimiter !== stack.context.endDelimiter
        ) {
            let pos = 1;
            let nextChar = input.next;
            while (isWhitespace(nextChar)) nextChar = input.peek(pos++);
            if (nextChar === stack.context.startDelimiter) {
                input.acceptToken(QuoteLikeStartDelimiter, pos);
                return;
            }
        }

        if (input.next === stack.context.endDelimiter) {
            input.acceptToken(QuoteLikeEndDelimiter, 1);
            return;
        }

        if (input.next >= 0) {
            if (stack.canShift(StringContent)) {
                while (
                    input.next >= 0 &&
                    (stack.context.nestLevel > 0 ||
                        input.next !== stack.context.endDelimiter ||
                        (input.next === stack.context.endDelimiter && input.peek(-1) == 92))
                ) {
                    if (stack.context.startDelimiter !== stack.context.endDelimiter) {
                        if (input.next === stack.context.startDelimiter) ++stack.context.nestLevel;
                        if (input.next === stack.context.endDelimiter) --stack.context.nestLevel;
                    }
                    input.advance();
                }
                input.acceptToken(StringContent);
                return;
            } else if (stack.canShift(QWElement)) {
                while (
                    input.next >= 0 &&
                    !isWhitespace(input.next) &&
                    (stack.context.nestLevel > 0 ||
                        input.next !== stack.context.endDelimiter ||
                        (input.next === stack.context.endDelimiter && input.peek(-1) == 92))
                ) {
                    if (stack.context.startDelimiter !== stack.context.endDelimiter) {
                        if (input.next === stack.context.startDelimiter) ++stack.context.nestLevel;
                        if (input.next === stack.context.endDelimiter) --stack.context.nestLevel;
                    }
                    input.advance();
                }
                input.acceptToken(QWElement);
                return;
            }
        }
    },
    { contextual: true }
);

// These take a block or a list, so a slash after them starts a pattern, as in `grep /x/, @list`.
const blockListOperators = ['grep', 'map', 'join', 'sort', 'unpack'];

const precededByListOperator = (input: InputStream) => {
    let offset = -1;
    while (isWhitespace(input.peek(offset))) --offset;
    const end = offset;
    while (isIdentifierChar(input.peek(offset))) --offset;
    if (offset == end) return false;
    // Make sure this is not a variable, method call, package name, or hash key.
    const before = input.peek(offset);
    if (before == 36 /* $ */ || before == 64 /* @ */ || before == 37 /* % */ || before == 38 /* & */) return false;
    if (before == 62 /* > */ && input.peek(offset - 1) == 45 /* - */) return false;
    if (before == 58 /* : */ && input.peek(offset - 1) == 58 /* : */) return false;
    let word = '';
    for (let i = offset + 1; i <= end; ++i) word += String.fromCharCode(input.peek(i));
    return (
        listOperators.includes(word) ||
        blockListOperators.includes(word) ||
        word == 'print' ||
        word == 'printf' ||
        word == 'say'
    );
};

export const regex = new ExternalTokenizer(
    (input, stack) => {
        if (stack.canShift(patternMatchStart) && input.next == 47 /* / */) {
            const divisionToken = stack.parser.nodeSet.types.find(
                (t) => t.name == '/' && t.id !== patternMatchStart
            )?.id;
            if (typeof divisionToken !== 'number' || !stack.canShift(divisionToken) || precededByListOperator(input)) {
                input.acceptToken(patternMatchStart, 1);
                return;
            }
        }

        if (!(stack.context instanceof Context) || !stack.context.type.endsWith('regex')) return;

        if (
            stack.canShift(RegexOptions) &&
            stack.context.quoteLikeType &&
            isRegexOptionChar(input.next, stack.context.quoteLikeType)
        ) {
            while (input.next >= 0 && isRegexOptionChar(input.next, stack.context.quoteLikeType)) input.advance();
            input.acceptToken(RegexOptions);
            return;
        }

        if (stack.canShift(regexEnd)) {
            input.acceptToken(regexEnd);
            return;
        }
    },
    { contextual: true }
);

export const pod = new ExternalTokenizer((input, stack) => {
    if (stack.canShift(PodDirective)) {
        if (
            (input.peek(-1) == 10 /* \n */ || input.peek(-1) < 0) &&
            input.next == 61 /* = */ &&
            isASCIILetter(input.peek(1))
        ) {
            while ((input.next as number) >= 0 && (input.next as number) != 10) input.advance();
            input.acceptToken(PodDirective);
            return;
        }
    }

    if (stack.canShift(PodContent)) {
        while (input.next >= 0) {
            if (input.next != 10) {
                input.advance();
                continue;
            }
            input.advance();
            if (
                input.peek(0) == 61 /* = */ &&
                input.peek(1) == 99 /* c */ &&
                input.peek(2) == 117 /* u */ &&
                input.peek(3) == 116 /* t */ &&
                (input.peek(4) == 10 || input.peek(4) < 0)
            )
                break;
        }
        input.acceptToken(PodContent);
        return;
    }

    if (stack.canShift(PodCut)) {
        if (
            (input.peek(-1) == 10 || input.peek(-1) < 0) &&
            input.peek(0) == 61 /* = */ &&
            input.peek(1) == 99 /* c */ &&
            input.peek(2) == 117 /* u */ &&
            input.peek(3) == 116 /* t */ &&
            (input.peek(4) == 10 || input.peek(4) < 0)
        ) {
            input.acceptToken(PodCut, 4);
            return;
        }
    }
});

export const endData = new ExternalTokenizer((input, stack) => {
    if (stack.canShift(endDataBlock)) {
        while (input.advance() >= 0);
        input.acceptToken(endDataBlock);
    }
});

// Scan to the end of a sequence of digits beginning at start. Underscores are allowed in the sequence where Perl allows
// them.  Returns the position at the end of the sequence, which is the position started at if there were no digits at
// the start position.
const scanDigits = (input: InputStream, start: number) => {
    let pos = start;
    while (isDigit(input.peek(pos))) ++pos;
    if (pos == start) return start;
    while (input.peek(pos) == 95 /* _ */ && isDigit(input.peek(pos + 1))) {
        while (isDigit(input.peek(++pos)));
    }
    return pos;
};

const scanExponent = (input: InputStream, start: number) => {
    if (input.peek(start) != 101 /* e */ && input.peek(start) != 69 /* E */) return start;
    let pos = start + 1;
    if (input.peek(pos) == 43 /* + */ || input.peek(pos) == 45 /* - */) ++pos;
    const end = scanDigits(input, pos);
    return end == pos ? start : end;
};

// This tokenizer distinguishes a decimal point in a number from the first period in a range operator.
export const number = new ExternalTokenizer((input, stack) => {
    // A Version is preferred to a Float wherever one is allowed.
    if (!stack.canShift(Float) || stack.canShift(Version)) return;

    let pos = scanDigits(input, 0);
    let isFloat = false;

    if (input.peek(pos) == 46 /* . */ && input.peek(pos + 1) != 46 /* . */) {
        const fraction = scanDigits(input, pos + 1);
        // A dot with digits on neither side of it is the concatenation operator.
        if (fraction == pos + 1 && pos == 0) return;
        pos = fraction;
        isFloat = true;
    } else if (pos == 0) return;

    const exponentEnd = scanExponent(input, pos);
    if (exponentEnd > pos) {
        pos = exponentEnd;
        isFloat = true;
    }

    if (isFloat) input.acceptToken(Float, pos);
});

export const repetition = new ExternalTokenizer((input, stack) => {
    if (
        input.next == 120 /* x */ &&
        isDigit(input.peek(1)) &&
        stack.canShift(repetitionOperator) &&
        !precededByListOperator(input)
    )
        input.acceptToken(repetitionOperator, 1);
});
