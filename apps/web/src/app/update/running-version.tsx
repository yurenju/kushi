import { useContext, useEffect } from "react";
import { runningBuild } from "./running-build.ts";
import { UpdaterContext } from "./update-context.ts";
import { VersionDetails } from "./version-details.tsx";

/** The details of the build that runs, which checks for a new version as it mounts. */
export const RunningVersion = () => {
  const updater = useContext(UpdaterContext);
  useEffect(() => void updater?.check(), [updater]);
  return <VersionDetails {...runningBuild} updater={updater} />;
};
