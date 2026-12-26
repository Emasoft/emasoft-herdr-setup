import { View, div } from "gpui-kit";

// Holds the kanban view's scripts: kanban.sh, which the Kanban button of over9k-tabs runs, and view.js. Herdr has no
// web view, so the page shows in a window of macOS over Herdr's. Herdr wants a main.js here; it shows nothing.
export default class KanbanView extends View {
  render() {
    return div();
  }
}
