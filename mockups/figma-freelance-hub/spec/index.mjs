// Single source of truth combining all tokens, domain definitions, 5 flows, 35 screens, and 24 overlays

import { COLORS, TYPOGRAPHY, SPACING, RADIUS } from './tokens.mjs';
import {
  JOB_TYPES,
  PROFESSIONAL_TOOLS,
  FREELANCER_SIDEBAR,
  CLIENT_SIDEBAR,
  MOBILE_TABS,
  MY_TURN_COUNT,
  FORBIDDEN_TERMS,
  REQUIRED_ROUTES,
} from './domain.mjs';
import { FLOW_1, FLOW_2 } from './flows-part1.mjs';
import { FLOW_3 } from './flows-part2.mjs';
import { FLOW_4, FLOW_5 } from './flows-part3.mjs';

export const FLOWS = [FLOW_1, FLOW_2, FLOW_3, FLOW_4, FLOW_5];

export const SPEC = {
  meta: {
    productName: 'Freelance Hub',
    tagline: '소속사는 없어도, 나만의 매니저는 있다.',
    version: '2026.12',
    myTurnCount: MY_TURN_COUNT,
  },
  tokens: { COLORS, TYPOGRAPHY, SPACING, RADIUS },
  domain: {
    JOB_TYPES,
    PROFESSIONAL_TOOLS,
    FREELANCER_SIDEBAR,
    CLIENT_SIDEBAR,
    MOBILE_TABS,
    FORBIDDEN_TERMS,
    REQUIRED_ROUTES,
  },
  flows: FLOWS,
};
