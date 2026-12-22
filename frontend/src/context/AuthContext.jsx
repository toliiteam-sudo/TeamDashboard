import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('tolii_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('tolii_token')));

  useEffect(() => {
    const token = localStorage.getItem('tolii_token');
    if (!token) {
      setLoading(false);
      return;
    }

    api
      .getMe()
      .then((res) => {
        setUser(res.user);
        localStorage.setItem('tolii_user', JSON.stringify(res.user));
      })
      .catch((err) => {
        if (err?.status === 401 || err?.status === 403) {
          localStorage.removeItem('tolii_token');
          localStorage.removeItem('tolii_user');
          setUser(null);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const signIn = async (email, password) => {
    const data = await api.login({ email, password });
    localStorage.setItem('tolii_token', data.token);
    localStorage.setItem('tolii_user', JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  };

  const signInWithGoogle = async (credential) => {
    const data = await api.loginWithGoogle(credential);
    localStorage.setItem('tolii_token', data.token);
    localStorage.setItem('tolii_user', JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  };

  const updateCurrentUser = (nextUser) => {
    localStorage.setItem('tolii_user', JSON.stringify(nextUser));
    setUser(nextUser);
  };

  const signOut = () => {
    localStorage.removeItem('tolii_token');
    localStorage.removeItem('tolii_user');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signInWithGoogle, signOut, updateCurrentUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
