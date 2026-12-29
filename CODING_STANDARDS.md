# Coding Standards: JavaScript

These rules apply to all JavaScript code in this repository. If something isn't
covered here, follow the [Google JavaScript Style Guide](https://google.github.io/styleguide/jsguide.html).

## Formatting

- **Indentation:** 4 spaces, no tabs.
- **Line length:** no hard limit. Break long lines where that reads better.
  Prettier is set to 120 columns as a soft guide.
- **Quotes:** single quotes. Use template literals for interpolation.
- **Semicolons:** always.
- **Trailing commas:** in every multi-line array, object, parameter list and import.
- **Spaces inside braces:** `import { Logger } from './logger.js';`,
  `const { value } = reading;`, `{ a: 1 }`.
- **Braces:** the opening brace goes on the same line (`if (x) {`, `class Foo {`).
- **Arrow functions:** always put parentheses around parameters: `(x) => x * 2`.

## Braces and guard clauses

Braces are required on every `if`, `else`, `for`, `while` and `do`.

The one exception is a **guard clause**: a single `return`, `break`, `continue`
or `throw` that leaves early. A guard may drop its braces, but then it must sit
on the **same line** as its condition:

```js
if (readings.length === 0) return 0;             // good
if (!user) throw new Error('user is required');  // good

if (readings.length === 0)                       // bad: braceless body on the next line
    return 0;
```

A guard with more than one statement uses braces as normal.

## Vertical spacing

Code should be spacious:

- Put **a blank line after a group of guard clauses**, to separate them from the
  main body of the function.
- Separate logical steps inside a function with a blank line.
- Put one blank line between functions, methods and top-level declarations.
- Never put more than one blank line in a row.

## Naming

| Kind                                      | Style              | Example             |
|-------------------------------------------|--------------------|---------------------|
| Classes                                   | `PascalCase`       | `SensorBuffer`      |
| Functions, methods, variables, parameters | `camelCase`        | `pushReading()`     |
| Module-level constants                    | `UPPER_SNAKE_CASE` | `DEFAULT_CAPACITY`  |
| Private class members                     | `#camelCase`       | `#readings`         |
| Files                                     | `kebab-case`       | `sensor-buffer.js`  |

Treat acronyms as words: `loadHttpUrl`, not `loadHTTPURL`.

## Language rules

- **Modules:** ES modules (`import`/`export`) only, no `require`. Include the
  file extension in relative imports: `'./logger.js'`.
- **Exports:** named exports only. Never `export default`.
- **Variables:** `const` by default, `let` only when the variable is reassigned,
  never `var`.
- **Private members:** use `#private` fields and methods, not a `_` prefix.
- Use `class` syntax instead of prototype manipulation.
- Use `===` and `!==`, never `==` or `!=`.
- Use `?.` and `??` instead of manual `null`/`undefined` checks.
- Throw only `Error` objects or their subclasses.
- Prefer `async`/`await` over raw `.then()` chains.

## Comments

- Use `/** JSDoc */` on exported functions and classes, including
  `@param` and `@returns` types where they aren't obvious.
- Use `//` for comments inside code.

## Example

```js
import { Logger } from './logger.js';

const DEFAULT_CAPACITY = 1024;

/** Fixed-capacity buffer of sensor readings. */
export class SensorBuffer {
    #readings = [];
    #capacity;
    #logger;

    /**
     * @param {number} capacity
     * @param {Logger} [logger]
     */
    constructor(capacity = DEFAULT_CAPACITY, logger = undefined) {
        if (capacity <= 0) throw new RangeError('capacity must be positive');

        this.#capacity = capacity;
        this.#logger = logger;
    }

    /** Appends a reading. Returns false if the buffer is full. */
    push(reading) {
        if (this.#readings.length >= this.#capacity) {
            this.#logger?.warn('buffer full');
            return false;
        }

        this.#readings.push(reading);
        return true;
    }

    /** @returns {number} the mean value, or 0 if the buffer is empty */
    average() {
        if (this.#readings.length === 0) return 0;

        const sum = this.#readings.reduce((acc, { value }) => acc + value, 0);

        return sum / this.#readings.length;
    }
}
```

The guard in `push` keeps its braces because its body has two statements.

## Formatter

Use Prettier with this `.prettierrc.json`. It cannot add the blank line after
guard clauses, so add that by hand. With ESLint, set `curly: ['error', 'multi-line']`
so braceless guards are allowed only when they fit on one line.

```json
{
  "tabWidth": 4,
  "useTabs": false,
  "printWidth": 120,
  "singleQuote": true,
  "semi": true,
  "trailingComma": "all",
  "bracketSpacing": true,
  "arrowParens": "always"
}
```

# Coding Standards: Bash

These rules apply to all shell code in this repository, including scripts inside
workflow and action files. If something isn't covered here, follow the
[Google Shell Style Guide](https://google.github.io/styleguide/shellguide.html).

## Formatting

- **Indentation:** 4 spaces, no tabs. `case` branches are indented too.
- **Line length:** no hard limit. Break long lines where that reads better.
- **Redirects:** a space after the operator: `> "$file"`, `2> /dev/null`.
- **Blocks:** `; then` and `; do` go on the same line as `if`, `for` and `while`.

## Guard clauses

A **guard clause** leaves early, with a single `return`, `exit`, `break`,
`continue` or a function that exits. Write it with `||` or `&&` on **one line**:

```bash
[[ -n $version ]] || fail "no version given"  # good
[[ -f $file ]] || return 1                    # good

if [[ ! -f $file ]]; then                     # bad: three lines for one guard
    return 1
fi
```

A guard with more than one statement uses `if` as normal.

## Vertical spacing

Code should be spacious:

- Put **a blank line after a group of guard clauses**, to separate them from the
  main body of the function.
- Separate logical steps inside a function with a blank line.
- Put one blank line between functions.
- Never put more than one blank line in a row.

## Naming

| Kind                    | Style                | Example                  |
|-------------------------|----------------------|--------------------------|
| Functions and variables | `snake_case`         | `average_readings`       |
| Environment variables   | `UPPER_SNAKE_CASE`   | `SENSOR_LOG_DIR`         |
| Scripts                 | `kebab-case.sh`      | `average-readings.sh`    |
| Tests                   | `snake_case_test.sh` | `average_readings_test.sh` |

## Language rules

- Start every script with `#!/usr/bin/env bash` and `set -euo pipefail`.
- Only use what macOS's Bash 3.2 has: no associative arrays, `mapfile`, or `${name,,}`.
- Only use options that both GNU and BSD tools have.
- Use `[[ ]]`, not `[ ]`, and `$( )`, not backticks. Git hooks are POSIX `sh`, and use `[ ]`.
- Quote every expansion, except inside `[[ ]]` and plain assignments.
- Declare variables in functions `local`. Assign a command's output on a separate line
  from `local`, or its failure is lost.
- In GitHub workflows, pass expressions to scripts through `env:`. Never put `${{ }}`
  inside `run:`, where a value such as a branch name could run as code.
- Print errors on stderr, and say what failed.
- Silence a ShellCheck finding only on its own line, with the reason.

## Comments

Start each script with what it does and the environment variables it reads. Comment
a function when its name and arguments don't say it all.

## Tests

Tests are Bash scripts that need no network. Every function named `test_*` runs in
its own subshell and folder. Use real tools and files, and replace only what reaches
the network, such as `gh` and `curl`, with a fake on the `PATH`.

## Example

```bash
#!/usr/bin/env bash
# Prints the mean reading of each sensor log given as an argument.
#
# SENSOR_LOG_DIR is the folder that holds the logs, by default the current one.
set -euo pipefail

log_dir=${SENSOR_LOG_DIR:-.}

fail() {
    echo "average-readings: $1" >&2
    exit 1
}

# Prints the mean of a file with one reading per line.
average_readings() {
    local file=$1
    [[ -f $file ]] || fail "no such log: $file"
    [[ -s $file ]] || fail "empty log: $file"

    awk '{ sum += $1 } END { print sum / NR }' "$file"
}

main() {
    [[ $# -gt 0 ]] || fail "no sensor given"

    local sensor mean
    for sensor in "$@"; do
        mean=$(average_readings "$log_dir/$sensor.log")

        echo "$sensor: $mean"
    done
}

main "$@"
```

## Formatter

Use `shfmt`, which reads these settings from `.editorconfig`. It ignores that file
when it is given formatting flags such as `-i`, so run it without them. It cannot add
the blank line after guard clauses, so add that by hand.

```ini
[*]
indent_style = space
indent_size = 4

[{*.sh,.githooks/*}]
switch_case_indent = true
space_redirects = true
```

Lint with ShellCheck, using this `.shellcheckrc`:

```ini
# Follow `source` to files next to the script.
external-sources=true
source-path=SCRIPTDIR
```
