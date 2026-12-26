/** Prints the list of starter files as JSON (used by tests/starter-files-api.mjs). */
import { STARTER_FILES } from "../../src/worker/lib/starter-files";
console.log(JSON.stringify(STARTER_FILES));
