"use client";

import { createContext } from "react";
import type { TourDestination } from "./tourPages";

export const LibraryDocumentTourContext = createContext(false);

export const TourNavigationContext = createContext<TourDestination | null>(null);
