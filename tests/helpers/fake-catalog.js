// A stand-in for the catalog of the loader, to test a screen on its own.

const isSame = (a, b) =>
    a.name.toLowerCase() === b.name.toLowerCase() && a.maker.toLowerCase() === b.maker.toLowerCase();

/**
 * Creates a catalog that answers from `state`, which the test can change at any time. Actions are only
 * recorded: they don't change the state, and don't call the listeners.
 *
 * @param {object} [state] gets a default for each of these that is missing:
 *     - `levels`: the entries of the index, or `null`
 *     - `hasFailed`: whether the index failed
 *     - `copies`: the copies in the order to list them, or `null`. Next to `name`, `maker` and `hash`, each
 *       can have what the catalog knows about it: its `mark`, its `refreshStep`, and its `bytes`, without
 *       which reading it throws
 *     - `downloading`: the levels that are downloading
 *     - `canSave`, `canRemove`: whether `save` and `remove` work
 * @returns {object} the members of the real catalog, and:
 *     - `actions`: every call of `loadIndex`, `readCopies`, `save`, `download`, `refresh` and `remove`, in
 *       order, as `{ action, level, bytes }` with only the arguments that the action has
 *     - `notify(result)`: calls the listeners, as the real catalog does after a change
 */
export function createFakeCatalog(state = {}) {
    Object.assign(state, {
        levels: null,
        hasFailed: false,
        copies: [],
        downloading: [],
        canSave: true,
        canRemove: true,
        ...state,
    });

    const actions = [];
    const listeners = [];
    const find = (level) => state.copies?.find((copy) => isSame(copy, level));
    const toCopy = ({ name, maker, hash = null }) => ({ name, maker, hash });

    return {
        actions,

        notify(result) {
            listeners.forEach((listener) => listener(result));
        },

        loadIndex() {
            actions.push({ action: 'loadIndex' });
        },

        levels: () => state.levels,

        hasFailed: () => state.hasFailed,

        readCopies() {
            actions.push({ action: 'readCopies' });
        },

        copies: () => state.copies && state.copies.map(toCopy),

        copyOf(level) {
            const copy = find(level);

            return copy ? toCopy(copy) : null;
        },

        markOf: (level) => find(level)?.mark ?? null,

        read(level) {
            const bytes = find(level)?.bytes;
            if (!bytes) throw new Error(`Cannot read ${level.name}`);

            return bytes;
        },

        save(level, bytes) {
            actions.push({ action: 'save', level, bytes });

            return state.canSave;
        },

        download(level) {
            actions.push({ action: 'download', level });
        },

        isDownloading: (level) => state.downloading.some((other) => isSame(other, level)),

        refresh(level) {
            actions.push({ action: 'refresh', level });
        },

        refreshStep: (level) => find(level)?.refreshStep ?? null,

        remove(level) {
            actions.push({ action: 'remove', level });

            return state.canRemove;
        },

        subscribe(listener) {
            listeners.push(listener);
        },
    };
}
