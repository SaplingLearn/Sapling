import { useContext } from "react";
import { DisclaimerModal } from "@/components/DisclaimerModal";
import { ActiveTourPathContext } from "./tourNavigation";

// The tour previews Tutor. Present the normal acknowledgment before actual use.
export function TutorDisclaimer() {
  return useContext(ActiveTourPathContext) === "/learn" ? null : <DisclaimerModal />;
}
