import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = join(import.meta.dir, "..");

// The whole unit suite uses under a second of CPU time, and Stryker gives up on a mutant after about 5 seconds; this limit stops loops that Stryker no longer watches.
const CPU_SECONDS = 10;

const { positionals } = parseArgs({ allowPositionals: true });

let sources: string[];
let tests: string[];
if (positionals.length > 0) {
	sources = positionals.map((path) => relative(root, resolve(path)));
	tests = sources.map((source) => source.replace(/\.tsx?$/, ".test.ts"));
} else {
	// Bun.Glob matches nothing when ** is inside braces.
	sources = [
		"src/{core,feed,data}/**/*.ts",
		"src/state/{settings,url,store}.ts",
	]
		.flatMap((pattern) => [...new Bun.Glob(pattern).scanSync(root)])
		.filter(
			(path) => !path.endsWith(".test.ts") && !path.includes("/fixtures/"),
		);
	tests = ["src"];
}

// Stryker reports success when it finds nothing to mutate.
if (sources.length === 0) throw new Error("There are no files to mutate");
for (const path of [...sources, ...(positionals.length > 0 ? tests : [])]) {
	if (!(await Bun.file(join(root, path)).exists())) {
		throw new Error(`${path} does not exist`);
	}
}

const stryker = Bun.spawn(
	[
		"stryker",
		"run",
		"--mutate",
		sources.join(","),
		"--commandRunner.command",
		`ulimit -t ${CPU_SECONDS} && bun test --feature=DEBUG --bail ${tests.map((path) => `./${path}`).join(" ")}`,
	],
	{ cwd: root, stdio: ["inherit", "inherit", "inherit"], detached: true },
);

// Test processes caught in an endless loop outlive Stryker, so the whole group goes.
function killGroup(): void {
	try {
		process.kill(-stryker.pid, "SIGKILL");
	} catch {
		// Nothing in the group is left to stop.
	}
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
	process.on(signal, killGroup);
}
const exitCode = await stryker.exited;
killGroup();
process.exit(exitCode);
