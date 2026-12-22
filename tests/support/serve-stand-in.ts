import { StoryblocksStandIn } from "./stand-in.ts";

await new StoryblocksStandIn().start(Number(process.argv[2]));
