import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = join(import.meta.dir, "..");

// Stops endless loops. A mutant that reaches this limit counts as killed, so the limit is far above the CPU time of any run that ends: on a busy machine the suite without a mutant has used 17 seconds, and the slowest mutant 13. The wall-clock limit in stryker.config.json is far longer, because on a busy machine a slow test run would count as a detected mutant.
const CPU_SECONDS = 45;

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
		"src/offline/rules.ts",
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

// Without --no-orphans, Stryker would run on to its end after this process is killed.
const stryker = Bun.spawn(
	[
		"bun",
		"--no-orphans",
		"run",
		"stryker",
		"run",
		"--mutate",
		sources.join(","),
		"--commandRunner.command",
		`ulimit -t ${CPU_SECONDS} && bun test --feature=DEBUG --bail ${tests.map((path) => `./${path}`).join(" ")}`,
	],
	{ cwd: root, stdio: ["inherit", "inherit", "inherit"] },
);
process.exit(await stryker.exited);
