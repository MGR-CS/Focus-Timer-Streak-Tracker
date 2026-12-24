import { describeController } from '../core/support/controllerSuite.js';
import { SqliteTestRepository } from './support/sqliteTestRepository.js';

describeController((settings) => new SqliteTestRepository(settings));
