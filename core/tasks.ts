// The task catalog (docs/tasks.md): tasks/catalog.json, checked against the built-in agent packs when the app loads,
// like core/packs.ts does for packs/. Only this file reads tasks/; check:tasks holds it to that.
import { catalogProblems, ready, type DeptShell, type Task, type TaskCatalog } from "@/core/task-rules";
import { AGENT_PACKS } from "@/core/packs";
import catalog from "@/tasks/catalog.json";

const CATALOG = catalog as TaskCatalog;
const problems = catalogProblems(CATALOG, AGENT_PACKS);
if (problems.length) throw new Error(`tasks/catalog.json is malformed: ${problems.join("; ")}`);

/** Every task, in the order the list shows them. */
export const TASKS: readonly Task[] = CATALOG.tasks;
/** The departments a task can create, in the order the list groups them. */
export const DEPT_SHELLS: readonly DeptShell[] = CATALOG.departments;
/** A task by id, or null. */
export const taskById = (id: string): Task | null => TASKS.find((t) => t.id === id) ?? null;
/** The tasks that can be picked now (each has an agent pack). */
export const readyTasks = (): Task[] => TASKS.filter(ready);
/** A department shell by key, or null. */
export const shellByKey = (key: string): DeptShell | null => DEPT_SHELLS.find((d) => d.key === key) ?? null;
