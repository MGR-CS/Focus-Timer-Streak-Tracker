import { describeController } from './support/controllerSuite.js';
import { FakeRepository } from './support/fakeRepository.js';

describeController((settings) => new FakeRepository(settings));
