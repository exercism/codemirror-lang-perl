import { strict as assert } from 'assert';
import { spawnSync } from 'child_process';
import { perlLanguage } from '../dist/index.js';

const backslashes = [
    'my $x = "a\\',
    'my $x = "\\',
    'my $x = "$y\\',
    'my $x = `ls\\',
    'my $x = qq{a\\',
    'my $x = qx{ls\\',
    'my $x = $y =~ /\\',
    'my $x = $y =~ /a\\',
    'my $x = $y =~ m{a\\',
    'my $x = qr/a\\',
    '$y =~ s/a\\',
    '$y =~ s/a/b\\',
    'print <<"END";\nline\\',
    'print <<END;\n\\'
];

const programs = [
    `#!/usr/bin/env perl
package Garden::Plot v1.2;
use strict;
use feature qw(say signatures);
our @EXPORT_OK = qw<grow water\\>>;

sub grow ($self, $days = 1.5e3, %) {
    my %sizes = (small => 1, 'medium' => 0x1F, large => 1_000);
    foreach my $size (sort { $a <=> $b } keys %sizes) {
        next unless exists $sizes{$size};
        $self->{plants}[0]{height} += $sizes{$size} x 3;
    }
    return wantarray ? @{ $self->{plants} } : \\$self;
}

=head1 NAME

Garden

=cut

1;
`,
    `my $name = "Ann\\t\\x{263A}\\N{GREEK SMALL LETTER ALPHA}\\o{17}\\x41\\101 $plot->{name}[0] @{[ 1 + 1 ]}\\n";
my ($q, $cmd) = (q(it\\'s (nested) text), qx'date');
$name =~ s{(\\w+)\\s*}{\\u$1 }gxe if $name =~ /^\\d{2,3}[a-z\\]]\\/$/i;
(my $copy = $name) =~ tr/a-z\\//A-Z_/;
my @rows = map { [split /\\|/, $_] } grep /\\S/, <STDIN>;
print STDERR "$::total \${^MATCH} $Garden::Plot::count $$ $0\\n" if -e $name && !-d "$name/x";
`,
    `print <<"FIRST", <<'SECOND', <<~LAST;
Dear $name,\\t welcome to @{[ ucfirst $place ]}\\
FIRST
no $interpolation\\n here
SECOND
    indented \\$text
    LAST
while (my $file = <*.txt>) { open(my $in, '<', $file) or die "Can't open $file: $!" }
__END__
anything \\`
];

// A child process parses the programs, so that a parse that never ends can be stopped.
const parseInChild = (parseProgram: string) => {
    const script = `
        import { readFileSync } from 'fs';
        import { TreeFragment } from '@lezer/common';
        import { perlLanguage } from ${JSON.stringify(new URL('../dist/index.js', import.meta.url).href)};
        const parse = (code, end, fragments) => {
            try {
                return perlLanguage.parser.parse(code.slice(0, end), fragments);
            } catch (error) {
                throw new Error('Cannot parse ' + JSON.stringify(code.slice(0, end)), { cause: error });
            }
        };
        for (const code of JSON.parse(readFileSync(0, 'utf8'))) { ${parseProgram} }
    `;
    const { status, signal, stderr } = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
        cwd: import.meta.dirname,
        input: JSON.stringify(programs),
        timeout: 30000,
        encoding: 'utf8'
    });
    assert.equal(signal, null, 'The parser did not finish in time');
    assert.equal(status, 0, stderr);
};

describe('unfinished code', function () {
    this.timeout(40000);

    it('parses a backslash at the end of the file', function () {
        for (const code of backslashes) {
            assert.doesNotThrow(() => perlLanguage.parser.parse(code), code);
            assert.equal(perlLanguage.parser.parse(code).length, code.length, code);
        }
    });

    it('parses a program cut off at any position', function () {
        parseInChild('for (let end = 0; end <= code.length; ++end) parse(code, end);');
    });

    it('parses a program typed one character at a time', function () {
        parseInChild(`
            let tree = parse(code, 0);
            for (let end = 1; end <= code.length; ++end) {
                const typed = { fromA: end - 1, toA: end - 1, fromB: end - 1, toB: end };
                tree = parse(code, end, TreeFragment.applyChanges(TreeFragment.addTree(tree), [typed]));
            }
        `);
    });
});
