import { getImage } from "../../../testcontainers/src/utils/test-helper";

export const IMAGES = [
  "postgres:15.20-alpine",
  "postgres:16.16-alpine",
  "postgres:17.12-alpine",
  "postgres:18.7-alpine",
  getImage(__dirname),
];
