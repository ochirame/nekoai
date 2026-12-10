// Test setup file
import { config } from '../config';

// Override config for tests
config.dbPath = ':memory:';
config.logLevel = 'silent';
config.rateLimitMaxRequests = 1000;
config.rateLimitWindowMs = 60000;