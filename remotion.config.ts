import {Config} from '@remotion/cli/config';
import os from 'node:os';

Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);
// Use most CPU cores (default is half). Leaves one core free so the PC stays usable.
Config.setConcurrency(Math.max(1, os.cpus().length - 1));
