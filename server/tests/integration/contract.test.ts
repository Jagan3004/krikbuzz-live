import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createKrikbuzzServer, KrikbuzzAppContext } from '../../src/app.js';

describe('Krikbuzz Live API Contract Tests', () => {
  let ctx: KrikbuzzAppContext | null = null;

  afterEach(async () => {
    if (ctx) {
      await ctx.close();
      ctx = null;
    }
  });

  it('verifies health, auth & roles, live feed replay, predictions, chat rate-limit/moderation, and grounded Ask', async () => {
    ctx = await createKrikbuzzServer({
      sqlitePath: ':memory:',
      simulatorEnabled: false,
      redisUrl: null,
    });
    const app = ctx.app;

    // 1. Health contract
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('ok');

    // 2. Auth signup ignores privilege escalation to admin
    const signupRes = await request(app).post('/api/auth/signup').send({
      email: 'alice@example.com',
      password: 'Password123',
      name: 'Alice',
      role: 'admin',
    });
    expect(signupRes.status).toBe(201);
    expect(signupRes.body.token).toBeTruthy();
    expect(signupRes.body.user.role).toBe('fan');
    const fanToken = signupRes.body.token as string;

    // Fan login works
    const loginFan = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'Password123',
    });
    expect(loginFan.status).toBe(200);
    expect(loginFan.body.user.email).toBe('alice@example.com');

    // Admin login works
    const loginAdmin = await request(app).post('/api/auth/login').send({
      email: ctx.config.adminEmail,
      password: ctx.config.adminPassword,
    });
    expect(loginAdmin.status).toBe(200);
    expect(loginAdmin.body.user.role).toBe('admin');
    const adminToken = loginAdmin.body.token as string;

    // 3. Simulate is strictly admin-only
    const unauthSim = await request(app).post('/api/matches/demo/simulate').send({});
    expect(unauthSim.status).toBe(401);

    const fanSim = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({});
    expect(fanSim.status).toBe(403);

    // 4. Predictions before over 1 starts + duplicate rejection
    const predOver1 = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(predOver1.status).toBe(201);

    // Double prediction rejected
    const dupPred = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(dupPred.status).toBe(409);

    // Simulate 6 legal deliveries of 1 run each (total 6 runs -> bucket '6-10', exact hit = +10 pts!)
    for (let i = 0; i < 6; i++) {
      const simRes = await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ runs: 1 });
      expect(simRes.status).toBe(200);
      expect(simRes.body.ball.seq).toBe(i + 1);
    }

    // Over 1 is now started/completed -> predicting Over 1 is locked (409)
    const secondUser = await request(app).post('/api/auth/signup').send({
      email: 'bob@example.com',
      password: 'Password123',
      name: 'Bob',
    });
    const bobToken = secondUser.body.token as string;
    const lockedPred = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(lockedPred.status).toBe(409);

    // Leaderboard reflects Alice's +10 exact hit
    const lbRes = await request(app).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard[0].name).toBe('Alice');
    expect(lbRes.body.leaderboard[0].points).toBe(10);

    // 5. Balls since replay API
    const ballsSince2 = await request(app).get('/api/matches/demo/balls?since=2');
    expect(ballsSince2.status).toBe(200);
    expect(ballsSince2.body.balls.map((b: { seq: number }) => b.seq)).toEqual([3, 4, 5, 6]);

    // 6. Ask the match (grounded + refusal)
    const askScore = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer?' });
    expect(askScore.status).toBe(200);
    expect(askScore.body.answer).toMatch(/\d/);

    const askUnanswerable = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the stadium crowd attendance and weather?' });
    expect(askUnanswerable.status).toBe(200);
    expect(askUnanswerable.body.refused).toBe(true);

    // 7. Fan chat AI moderation (422) & rate limit (5 per 10s -> 6th returns 429)
    const abusiveRes = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ text: 'You are stupid trash go die' });
    expect(abusiveRes.status).toBe(422);

    // Send 5 clean messages (4 remaining in bob's window after the 1st request, or use alice's fresh window)
    for (let i = 0; i < 5; i++) {
      const okChat = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Great shot #${i + 1}!` });
      expect(okChat.status).toBe(201);
    }
    const rateLimited = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: '6th message too fast' });
    expect(rateLimited.status).toBe(429);

    // 8. G2 Innings summary on finishing innings (using fast t5-blitz match)
    const endInn = await request(app)
      .post('/api/matches/t5-blitz/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'complete_innings' });
    expect(endInn.status).toBe(200);
    expect(endInn.body.scorecard.innings1.completed).toBe(true);
    // Summary generation is asynchronous so a slow model never stalls balls.
    let summaries = await ctx.store.getInningsSummaries('t5-blitz', 1);
    const summaryDeadline = Date.now() + 2000;
    while (!summaries.length && Date.now() < summaryDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      summaries = await ctx.store.getInningsSummaries('t5-blitz', 1);
    }
    expect(summaries[0].highlights).toHaveLength(3);
  });

  it('rechecks the over lock inside the prediction write transaction', async () => {
    ctx = await createKrikbuzzServer({ sqlitePath: ':memory:', simulatorEnabled: false, redisUrl: null });
    const user = await ctx.store.findUserByEmail('fan@krikbuzz.live');
    expect(user).not.toBeNull();
    const input = { id: 'late-prediction', userId: user!.id, userName: user!.name, matchId: 'demo', cycle: 1, innings: 1 as const, over: 1, bucket: '0-5' as const };
    await expect(ctx.store.createPrediction({ ...input, id: 'future', over: 2 })).rejects.toThrow(/next over/);
    expect(await ctx.store.hasOverStarted('demo', 1, 1, 1)).toBe(false);
    await ctx.simulator.simulateNextBall('demo');
    await expect(ctx.store.createPrediction(input)).rejects.toThrow(/started|changed/);
    expect(await ctx.store.getUserPredictions('demo', user!.id, 1)).toHaveLength(0);
  });

  it('does not wait for an innings-summary model before releasing the simulator', async () => {
    ctx = await createKrikbuzzServer({ sqlitePath: ':memory:', simulatorEnabled: false, redisUrl: null });
    let resolveModel!: (value: null) => void;
    const slowModel = new Promise<null>((resolve) => { resolveModel = resolve; });
    Object.defineProperty(ctx.llm, 'isConfigured', { get: () => true });
    ctx.llm.complete = async () => slowModel;
    try {
      for (let i = 0; i < 29; i++) await ctx.simulator.simulateNextBall('t5-blitz', { runs: 0, isWicket: false });
      const completed = await Promise.race([
        ctx.simulator.simulateNextBall('t5-blitz', { runs: 0, isWicket: false }).then(() => true),
        new Promise<false>((resolve) => setTimeout(() => resolve(false), 500)),
      ]);
      expect(completed).toBe(true);
    } finally {
      resolveModel(null);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  });
});
