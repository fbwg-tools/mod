# Agent instructions

Follow CODING_STANDARDS.md for all code.

`custom-level-loader.js` is the exception to its language rules. It is a classic script that runs unbundled in Chromium 66 and patches the game, so it has no modules, no `?.` or `??`, and does change prototypes.

## Where things are

- [CODING_STANDARDS.md](CODING_STANDARDS.md): how to write JavaScript and Bash here.
- [ARCHITECTURE.md](ARCHITECTURE.md): the map of the code, its conventions and its hazards.
- `GLOSSARY.md`: the domain language, once there is one.
- [docs/specs/](docs/specs/README.md): what each feature does and why.
- [docs/adr/](docs/adr/README.md): architecture decisions.
- `docs/reviews/`: working reports of reviews, ignored by git.

## Branches

- Branch features from `develop`, and squash-merge them back through a pull request with one approval. Admins can bypass this.
- Use Conventional Commits. The release tooling reads them to pick the version and write the changelog.
- CI opens the release pull request from `release/next` into `master`. Merge it with a merge commit, never a squash. Leave versions, tags and `CHANGELOG.md` to CI.

## Commands

| Command          | Does                                                          |
|------------------|---------------------------------------------------------------|
| `make dev-setup` | installs the dependencies and linters                         |
| `make dev`       | installs the working copy into the real Steam games (Linux)   |
| `make build`     | packs the last commit into `dist/fbwg-mod.zip`                |
| `make test`      | runs every test                                               |
| `make lint`      | runs the linters and checks formatting                        |
| `make format`    | formats the JavaScript and shell scripts                      |
| `make clean`     | removes build output and caches                               |

`make release` is for CI only.
