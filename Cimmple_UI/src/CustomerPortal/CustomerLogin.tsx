import React, { useState } from "react";
import { Form, Button } from "react-bootstrap";
import { Link, useHistory, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { AuthService } from "../Common/Services/AuthService";
import PasswordInput from "../Common/Components/PasswordInput";
import "../Login/Login.scss";

export const CustomerLogin: React.FC = () => {
  const history = useHistory();
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      await AuthService.customerLogin(tenantCode, email.trim(), password);
      toast.success("Signed in");
      history.push(`/customer/${tenantCode}`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error.message || "Login failed");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-page">
      <aside className="login-brand" aria-label="Cimmple customer portal">
        <div className="login-brand-top">
          <div className="login-brand-mark">
            <img src="/logo.svg" alt="" />
            <span>Cimmple</span>
          </div>
        </div>
        <div className="login-brand-copy">
          <h1>
            Request portal for <em>{tenantCode}</em>
          </h1>
          <p>Submit requirements, discuss details, and accept quotations from your shop.</p>
        </div>
      </aside>
      <main className="login-panel">
        <div className="login-panel-inner">
          <div className="login-panel-header">
            <h2>Customer sign in</h2>
            <p>Use the email you registered with</p>
          </div>
          <Form className="login-form" onSubmit={handleLogin}>
            <Form.Group className="mb-3">
              <Form.Label>Email</Form.Label>
              <Form.Control type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Password</Form.Label>
              <PasswordInput className="form-control" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Form.Group>
            <Button type="submit" className="w-100 login-submit" disabled={isLoading}>
              {isLoading ? "Signing in…" : "Sign in"}
            </Button>
          </Form>
          <p className="mt-3 mb-0">
            New here? <Link to={`/customer/${tenantCode}/signup`}>Create an account</Link>
          </p>
        </div>
      </main>
    </div>
  );
};
