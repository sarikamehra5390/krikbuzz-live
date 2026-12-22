import bcrypt from "bcryptjs"
import jwt from "jsonwebtoken"
import { z } from "zod"
import { prisma } from "../config/prisma.js"

const signupSchema = z.object({
    name : z.string().trim().min(2).max(50),
    email: z.email().trim().toLowerCase(),
    password: z.string().min(8).max(72),
})

export const signupUser = async (req, res, next) => {
    try{
         
        //1. validate incoming data
        const validation = signupSchema.safeParse(req.body)

        if(!validation.success){
            return res.status(400).json({
                message: "Invalid registration details",
                errors: validation.error.issues
            })
        }

        const {name, email, password} = validation.data

        // 2. check whether user already exists
        const existingUser = await prisma.user.findUnique({
            where: { email }
        }) 

        if(existingUser){
            return res.status(409).json({
                message: "Email is already registered"
            })
        }

        // 3. hash password

        const passwordHash = await bcrypt.hash(password, 12)

        //4. create user, role defaults to FAN from the database, never accept the role diretly from signup input 

        const user = await prisma.user.create({
            data: {
                name, 
                email,
                passwordHash
            },
            select: {
                id: true,
                name: true,
                email: true,
                role: true,
                createdAt: true,
            }
        })

        // 5. generate the JWT 
        if(!process.env.JWT_SECRET){
            throw new Error("JWT_SECRET is not configured")
        }

        const token = jwt.sign(
            {
                sub: user.id,
                role: user.role,
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "1d",

            }
        )

        //6. send response
        return res.status(201).json({
            message: "Registration successful",
            token,
            user,
        })
    }
    catch(error){
        // handle duplictae email race condition
        if(error.code == "P2002"){
            return res.status(409).json({
                message: "Email is already registered"
            })
        }

        next(error)
    }
};

// login schema 

const loginSchema = z.object({
    email: z.email().trim().toLowerCase(),
    password: z.string().min(1).max(72)
})

export const loginUser = async (req, res, next) => {
    try {
        
        // 1. validate input 
        const validation = loginSchema.safeParse(req.body)

        if(!validation.success){
            return res.status(400).json({
                message: "Invalid login details",
                errors: validation.error.issues
            })
        }

        const {email , password} = validation.data
        

        // 2. check JWT configuration

        if(!process.env.JWT_SECRET){
            throw new Error("JWT_SECRET is not configured")
        }

        // 3. Find user by email 
        const user = await prisma.user.findUnique({
            where: { email }
        })

        if(!user){
            return res.status(401).json({
                message: "Inavalid email or password"
            })
        }

        // 4. compare entered password with stored hash
        const isPasswordValid = await bcrypt.compare(
            password,
            user.passwordHash
        )

        if(!isPasswordValid){
            return res.status(401).json({
                message: "Invalid email or password"
            })
        }

        //5. generate JWT 
        const token = jwt.sign(
            {
                sub: user.id,
                role: user.role
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "1d"
            }
        )

        // 6. send response without password hash
        return res.status(200).json({
            message: "Login successful",
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        })

    } catch (error) {
        next(error)
    }
}

// Get Current User API

export const getCurrentUser = async (req, res, next) => {
    try {
        const user = await prisma.user.findUnique({
            where: {
                id: req.user.id
            },
            select: {
                id: true,
                name: true,
                email: true,
                role:true,
                createdAt: true,
            }
        })

        if(!user){
            return res.status(404).json({
                message: "User not found"
            })
        }

        return res.status(200).json({
            message:"User fetched successfully",
            user,
        })
    } catch (error) {
        next(error)
    }
}

// logout 
export const logoutUser = async (req, res) => {
    return res.status(200).json({
        message: "Logout successful. Please clear your Authentication token."
    })
}