import { useEffect, useState } from "react";
import RegisterPage from "./components/RegisterPage.jsx";
import LoginPage from "./components/LoginPage.jsx";
import ProfilePage from "./components/ProfilePage.jsx";
import { getToken } from "./utils/authStorage.js";

function App() {
  const [page, setPage] = useState(getToken() ? "profile" : "login");

  useEffect(() => {
    const timer = setInterval(() => {
      setPage((currentPage) => {
        const token = getToken();

        if (token) {
          return currentPage === "profile" ? currentPage : "profile";
        }

        return currentPage === "profile" ? "login" : currentPage;
      });
    }, 500);

    return () => clearInterval(timer);
  }, []);

  function goToLogin() {
    setPage("login");
  }

  function goToRegister() {
    setPage("register");
  }

  function handleLogout() {
    setPage("login");
  }

  if (page === "profile") {
    return <ProfilePage onLogout={handleLogout} />;
  }

  if (page === "register") {
    return <RegisterPage onSwitchToLogin={goToLogin} />;
  }

  return <LoginPage onSwitchToRegister={goToRegister} />;
}

export default App;
