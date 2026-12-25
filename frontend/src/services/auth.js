import { apiRequest } from "./api";
import { clearToken, saveToken } from "./session";
export { clearToken, getToken } from "./session";

//Register a new user 
export const signup = async ({ name, email , password }) => {
    const data = await apiRequest("/api/auth/signup", { method: "POST", body: { name, email, password } })

    saveToken(data.token)

    return data.user
}

//Login existing user 
export const login = async ({email, password }) => {
    const data = await apiRequest("/api/auth/login", { method: "POST", body: { email, password } })

    saveToken(data.token)

    return data.user
}

// get auheticated user

export const getCurrentUser = async () => {
    const data = await apiRequest("/api/auth/me", { method: "GET", auth: true })
    return data.user
}

//Logout user 
export const logout = async () => {

    try {
        await apiRequest("/api/auth/logout", { method: "POST", auth: true })
    }

    finally {
        // always clear the local token 
        clearToken()
    }
}
