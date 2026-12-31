import { type TestLogger } from "@paperback/types";

import { ToonkotsuCanvas } from "../ToonkotsuCanvas/main.js";
import sourceInfo from "../ToonkotsuCanvas/pbconfig.js";
import { TestSuite, registerDefaultTests } from "./suite.js";

export async function runTests(logger: TestLogger) {
  const suite = new TestSuite("ToonkotsuCanvas tests", logger);
  registerDefaultTests(suite, ToonkotsuCanvas, sourceInfo);

  await suite.run();
}
