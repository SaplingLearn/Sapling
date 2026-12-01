"use client";

import { createContext } from "react";
import type { TourDestination } from "./tourPages";

export const TourNavigationContext = createContext<TourDestination | null>(null);
