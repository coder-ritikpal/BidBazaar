import { jest } from "@jest/globals";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import request from "supertest";

await jest.unstable_mockModule("../../src/broker/rabbit.js", () => ({
  publishToQueue: jest.fn(),
}));

import "../../test/setup.js";

import app from "../../src/app.js";
import userModel from "../../src/models/user.model.js";
import * as authService from "../../src/services/auth.service.js";
import config from "../../src/config/config.js";

describe("Auth - Admin Role, Ban & User Management", () => {
  const originalAdminEmails = process.env.ADMIN_EMAILS;

  beforeEach(() => {
    process.env.ADMIN_EMAILS = "boss@bidbazaar.test, secondadmin@bidbazaar.test";
  });

  afterAll(() => {
    if (originalAdminEmails === undefined) {
      delete process.env.ADMIN_EMAILS;
    } else {
      process.env.ADMIN_EMAILS = originalAdminEmails;
    }
  });

  const createUser = async ({ firstName, lastName, email, password = "password123", role = "user", isBanned = false, bannedReason = null }) => {
    const hashedPassword = await bcrypt.hash(password, 10);
    return userModel.create({
      fullName: { firstName, lastName },
      email,
      password: hashedPassword,
      role,
      isBanned,
      bannedReason,
    });
  };

  const signTokenFor = (user) =>
    jwt.sign({ id: user._id, role: user.role || "user" }, config.JWT_SECRET, { expiresIn: "2d" });

  it("auto-assigns admin role on registration when email is in ADMIN_EMAILS", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({
        fullName: { firstName: "Root", lastName: "Admin" },
        email: "boss@bidbazaar.test",
        password: "password123",
      });

    expect(res.statusCode).toBe(201);
    expect(res.body.user.role).toBe("admin");
    const decoded = jwt.verify(res.body.token, config.JWT_SECRET);
    expect(decoded.role).toBe("admin");
  });

  it("auto-promotes an existing user on login if their email is in ADMIN_EMAILS", async () => {
    await createUser({
      firstName: "Second",
      lastName: "Admin",
      email: "secondadmin@bidbazaar.test",
      role: "user",
    });

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "secondadmin@bidbazaar.test", password: "password123" });

    expect(res.statusCode).toBe(200);
    expect(res.body.user.role).toBe("admin");
    const decoded = jwt.verify(res.body.token, config.JWT_SECRET);
    expect(decoded.role).toBe("admin");
  });

  it("blocks regular users from accessing admin user endpoints", async () => {
    const normalUser = await createUser({
      firstName: "Normal",
      lastName: "User",
      email: "normal@bidbazaar.test",
    });
    const token = signTokenFor(normalUser);

    const res = await request(app)
      .get("/api/auth/admin/users")
      .set("Authorization", `Bearer ${token}`);

    expect(res.statusCode).toBe(403);
    expect(res.body.message).toMatch(/admin/i);
  });

  it("allows admin to list, search, and filter users without exposing passwords", async () => {
    const admin = await createUser({
      firstName: "Root",
      lastName: "Admin",
      email: "boss@bidbazaar.test",
      role: "admin",
    });
    await createUser({ firstName: "Alice", lastName: "Seller", email: "alice@example.com" });
    await createUser({ firstName: "Bob", lastName: "Scammer", email: "bob+spam@example.com", isBanned: true, bannedReason: "Fraud" });

    const token = signTokenFor(admin);

    const allRes = await request(app)
      .get("/api/auth/admin/users")
      .set("Authorization", `Bearer ${token}`);

    expect(allRes.statusCode).toBe(200);
    expect(allRes.body.users).toHaveLength(3);
    expect(allRes.body.pagination.total).toBe(3);
    allRes.body.users.forEach((u) => {
      expect(u.password).toBeUndefined();
    });

    const searchRes = await request(app)
      .get("/api/auth/admin/users")
      .query({ search: "bob+spam", status: "banned" })
      .set("Authorization", `Bearer ${token}`);

    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.body.users).toHaveLength(1);
    expect(searchRes.body.users[0].email).toBe("bob+spam@example.com");
    expect(searchRes.body.users[0].isBanned).toBe(true);
  });

  it("bans a user, blocks their existing JWT and login, and allows unbanning", async () => {
    const admin = await createUser({
      firstName: "Root",
      lastName: "Admin",
      email: "boss@bidbazaar.test",
      role: "admin",
    });
    const target = await createUser({
      firstName: "Bad",
      lastName: "Actor",
      email: "bad@example.com",
    });

    const adminToken = signTokenFor(admin);
    const targetToken = signTokenFor(target);

    // Ban target user
    const banRes = await request(app)
      .patch(`/api/auth/admin/users/${target._id}/ban`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isBanned: true, reason: "Shill bidding" });

    expect(banRes.statusCode).toBe(200);
    expect(banRes.body.user.isBanned).toBe(true);
    expect(banRes.body.user.bannedReason).toBe("Shill bidding");

    // Existing JWT is immediately blocked
    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${targetToken}`);
    expect(meRes.statusCode).toBe(403);

    // Login is blocked
    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "bad@example.com", password: "password123" });
    expect(loginRes.statusCode).toBe(403);

    // Google OAuth callback redirects banned user cleanly
    const dbTarget = await userModel.findById(target._id);
    const redirectUrl = await authService.handleGoogleAuthCallback(dbTarget);
    expect(redirectUrl).toContain("error=account_banned");

    // Unban target user
    const unbanRes = await request(app)
      .patch(`/api/auth/admin/users/${target._id}/ban`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isBanned: false });

    expect(unbanRes.statusCode).toBe(200);
    expect(unbanRes.body.user.isBanned).toBe(false);
    expect(unbanRes.body.user.bannedReason).toBeNull();
  });

  it("prevents self-ban, self-demotion, and banning or demoting root admins", async () => {
    const rootAdmin = await createUser({
      firstName: "Root",
      lastName: "Admin",
      email: "boss@bidbazaar.test",
      role: "admin",
    });
    const helperAdmin = await createUser({
      firstName: "Helper",
      lastName: "Admin",
      email: "helper@example.com",
      role: "admin",
    });
    const normalUser = await createUser({
      firstName: "Regular",
      lastName: "User",
      email: "regular@example.com",
      role: "user",
    });

    const rootToken = signTokenFor(rootAdmin);
    const helperToken = signTokenFor(helperAdmin);

    const selfBan = await request(app)
      .patch(`/api/auth/admin/users/${rootAdmin._id}/ban`)
      .set("Authorization", `Bearer ${rootToken}`)
      .send({ isBanned: true });
    expect(selfBan.statusCode).toBe(400);

    const selfDemote = await request(app)
      .patch(`/api/auth/admin/users/${rootAdmin._id}/role`)
      .set("Authorization", `Bearer ${rootToken}`)
      .send({ role: "user" });
    expect(selfDemote.statusCode).toBe(400);

    const banRoot = await request(app)
      .patch(`/api/auth/admin/users/${rootAdmin._id}/ban`)
      .set("Authorization", `Bearer ${helperToken}`)
      .send({ isBanned: true });
    expect(banRoot.statusCode).toBe(403);

    const demoteRoot = await request(app)
      .patch(`/api/auth/admin/users/${rootAdmin._id}/role`)
      .set("Authorization", `Bearer ${helperToken}`)
      .send({ role: "user" });
    expect(demoteRoot.statusCode).toBe(403);

    // Promoting and demoting a regular user succeeds
    const promoteRes = await request(app)
      .patch(`/api/auth/admin/users/${normalUser._id}/role`)
      .set("Authorization", `Bearer ${rootToken}`)
      .send({ role: "admin" });
    expect(promoteRes.statusCode).toBe(200);
    expect(promoteRes.body.user.role).toBe("admin");

    const demoteRes = await request(app)
      .patch(`/api/auth/admin/users/${normalUser._id}/role`)
      .set("Authorization", `Bearer ${rootToken}`)
      .send({ role: "user" });
    expect(demoteRes.statusCode).toBe(200);
    expect(demoteRes.body.user.role).toBe("user");
  });

  it("returns a refreshed admin JWT on /me when a logged-in user is promoted", async () => {
    const target = await createUser({
      firstName: "Promoted",
      lastName: "User",
      email: "promoted@example.com",
      role: "user",
    });
    const staleUserToken = signTokenFor(target);

    await userModel.findByIdAndUpdate(target._id, { role: "admin" });

    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${staleUserToken}`);

    expect(meRes.statusCode).toBe(200);
    expect(meRes.body.user.role).toBe("admin");
    expect(meRes.body.token).toBeDefined();
    const decoded = jwt.verify(meRes.body.token, config.JWT_SECRET);
    expect(decoded.role).toBe("admin");
  });

  it("supports batch filtering admin users by comma-separated ids", async () => {
    const rootAdmin = await createUser({
      firstName: "Root",
      lastName: "Admin",
      email: "root@example.com",
      role: "admin",
    });
    const sellerOne = await createUser({
      firstName: "Seller",
      lastName: "One",
      email: "s1@example.com",
    });
    await createUser({
      firstName: "Seller",
      lastName: "Two",
      email: "s2@example.com",
    });

    const token = signTokenFor(rootAdmin);
    const res = await request(app)
      .get("/api/auth/admin/users")
      .query({ ids: sellerOne._id.toString() })
      .set("Authorization", `Bearer ${token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.users).toHaveLength(1);
    expect(res.body.users[0].email).toBe("s1@example.com");
  });
});
