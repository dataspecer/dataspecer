# React components for PSM tree visualization

PSM schema is visualized as a tree in the UI, where some entities are grouped on a single line to make the tree more readable. Association is an example as it points to a single object. Hence we can join these two entities on a single line.

Each row is rendered by `DataPsmBaseRow`, which has slots. Slots are places where you can insert other react components that will be rendered on the row in a specific place. For example, `DataPsmAssociationEndItem` sets its own slots (such as buttons, text, and icons) and calls `DataPsmClassItem` that adds additional buttons and text, and calls `DataPsmBaseRow` to render the row (as the row ends with a class).

Editing follows entity ownership. The specification adapter configures the store to reject writes to structures owned by other specifications. `useIsPsmEntityEditable` exposes that policy to the UI and also respects the explicit read-only context used by previews.

Each component checks the entities its actions modify before contributing actions to a row. A row can combine an editable association with a foreign target, so filtering all actions by the last entity would incorrectly disable the association. Similarly, the inheritance view can display local specializations beneath a foreign base. Read-only state must not propagate through visual nesting; `DataPsmItemTreeContext.readonly` is reserved for explicitly read-only views.

Each component wraps its own text and icons in `DataPsmEntityContent`, which dims them according to their entity's ownership. Incoming row slots and subtrees remain outside that wrapper so that mixed rows preserve the appearance of each entity and opacity does not compound. Detail tabs establish a `ReadOnlyContext` per entity; controls consume it, and `useSaveHandler` excludes read-only fields from saving. Expansion, inspection and local reference management remain available.

Property moves validate both containers and the property through `canMoveProperty`. Moving between models is unsupported even when both models belong to the current specification. Multi-entity operations must validate their write targets before enqueueing their first operation. Adding a specialization to a foreign base is unavailable because the operation creates the specialization in the base's structure.
