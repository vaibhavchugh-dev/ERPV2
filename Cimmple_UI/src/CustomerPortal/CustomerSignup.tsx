import React, { useState } from "react";
import { Form, Button } from "react-bootstrap";
import { Link, useHistory, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { AuthService } from "../Common/Services/AuthService";
import PasswordInput from "../Common/Components/PasswordInput";
import "../Login/Login.scss";

export const CustomerSignup: React.FC = () => {
  const history = useHistory();
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 10) {
      toast.error("Password must be at least 10 characters (tenant policy).");
      return;
    }
    setIsLoading(true);
    try {
      const result = await AuthService.customerSignup({
        tenantCode,
        email: email.trim(),
        password,
        companyName: companyName.trim(),
        contactName: contactName.trim(),
        phone: phone.trim() || undefined,
      });
      if ("accountCreated" in result && result.accountCreated) {
        toast.success(result.message || "Account created. Please sign in.");
        history.push(`/customer/${tenantCode}/login`);
        return;
      }
      toast.success("Account created");
      history.push(`/customer/${tenantCode}`);
    } catch (error: any) {
      const msg =
        error?.code === "ECONNABORTED"
          ? "Signup timed out. Restart the API if it was stuck, then try again."
          : error?.response?.data?.message || error.message || "Signup failed";
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-page">
      <aside className="login-brand">
        <div className="login-brand-top">
          <div className="login-brand-mark">
            <img src="/logo.svg" alt="" />
            <span>Cimmple</span>
          </div>
        </div>
        <div className="login-brand-copy">
          <h1>
            Join the <em>{tenantCode}</em> request portal
          </h1>
          <p>Create an account to submit requirements and collaborate on quotes.</p>
        </div>
      </aside>
      <main className="login-panel">
        <div className="login-panel-inner">
          <div className="login-panel-header">
            <h2>Create account</h2>
          </div>
          <Form className="login-form" onSubmit={handleSignup}>
            <Form.Group className="mb-3">
              <Form.Label>Company name</Form.Label>
              <Form.Control value={companyName} onChange={(e) => setCompanyName(e.target.value)} required />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Your name</Form.Label>
              <Form.Control value={contactName} onChange={(e) => setContactName(e.target.value)} required />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Email</Form.Label>
              <Form.Control type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Phone (optional)</Form.Label>
              <Form.Control value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Password</Form.Label>
              <PasswordInput className="form-control" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <Form.Text muted>At least 10 characters; include upper/lower/number/special if your shop requires them.</Form.Text>
            </Form.Group>
            <Button type="submit" className="w-100 login-submit" disabled={isLoading}>
              {isLoading ? "Creating…" : "Create account"}
            </Button>
          </Form>
          <p className="mt-3 mb-0">
            Already registered? <Link to={`/customer/${tenantCode}/login`}>Sign in</Link>
          </p>
        </div>
      </main>
    </div>
  );
};
